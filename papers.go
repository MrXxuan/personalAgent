package main

import (
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

type paperTopic struct {
	Label string `json:"label"`
	Query string `json:"query"`
}

var (
	paperCategory = regexp.MustCompile(`^[a-z]{1,16}(-[a-z]{1,12})?(\.[A-Za-z]{1,16}(-[A-Za-z]{1,12})?)?$`)
	paperTerms    = regexp.MustCompile(`^[a-zA-Z0-9 .#+/&'()_-]+$`)
	paperWord     = regexp.MustCompile(`[a-zA-Z0-9]`)
	paperID       = regexp.MustCompile(`^([0-9]{4}\.[0-9]{4,5})(?:v[0-9]+)?$`)
)

// Accept a category code or a literal search phrase, never a raw API URL or
// arbitrary arXiv query expression. Display labels stay on the local server.
func paperQuery(raw string) string {
	q := strings.TrimSpace(raw)
	category := strings.HasPrefix(strings.ToLower(q), "cat:")
	if category {
		q = strings.TrimSpace(q[4:])
	}
	if (category || strings.Contains(q, ".")) && paperCategory.MatchString(q) {
		return "cat:" + q
	}
	if category || !paperTerms.MatchString(q) || !paperWord.MatchString(q) {
		return ""
	}
	return `all:"` + strings.Join(strings.Fields(q), " ") + `"`
}

func readPaperTopics(body io.Reader) ([]paperTopic, error) {
	var req struct {
		Topics []paperTopic `json:"topics"`
	}
	dec := json.NewDecoder(body)
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF || len(req.Topics) < 1 || len(req.Topics) > 6 {
		return nil, errors.New("请设置 1 到 6 个论文方向。")
	}
	labels, queries := map[string]bool{}, map[string]bool{}
	for i := range req.Topics {
		t := &req.Topics[i]
		if utf8.RuneCountInString(t.Label) > 40 || utf8.RuneCountInString(t.Query) > 100 ||
			strings.IndexFunc(t.Label+t.Query, unicode.IsControl) != -1 || strings.ContainsAny(t.Label, "<>\uFFFD") {
			return nil, errors.New("论文方向名称限 40 个字符，查询限 100 个字符，不支持控制字符或尖括号。")
		}
		t.Label = strings.TrimSpace(t.Label)
		t.Query = paperQuery(t.Query)
		if t.Label == "" || t.Query == "" {
			return nil, errors.New("请填写方向名称及英文关键词或 arXiv 分类。")
		}
		label, query := strings.ToLower(t.Label), strings.ToLower(t.Query)
		if labels[label] || queries[query] {
			return nil, errors.New("请勿重复填写方向名称或查询。")
		}
		labels[label], queries[query] = true, true
	}
	return req.Topics, nil
}

type paperAuthor struct {
	Name string `xml:"name"`
}
type paperEntry struct {
	ID        string        `xml:"id"`
	Title     string        `xml:"title"`
	Published string        `xml:"published" json:"publishedAt"`
	Summary   string        `xml:"summary"`
	Authors   []paperAuthor `xml:"author"`
}

func paperField(s string, limit int) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	if len(r) <= limit {
		return string(r)
	}
	return string(r[:limit-1]) + "…"
}

func parsePapers(data []byte, topic paperTopic, now time.Time) ([]Card, error) {
	var entries []paperEntry
	source := "arXiv"
	if topic.Query == "" {
		var daily []struct{ Paper paperEntry }
		if err := json.Unmarshal(data, &daily); err != nil {
			return nil, err
		}
		source = "Hugging Face Daily Papers"
		for _, row := range daily {
			entries = append(entries, row.Paper)
		}
	} else {
		var feed struct {
			XMLName xml.Name     `xml:"feed"`
			Entries []paperEntry `xml:"entry"`
		}
		if err := xml.Unmarshal(data, &feed); err != nil {
			return nil, err
		}
		entries = feed.Entries
	}
	var out []Card
	for _, p := range entries {
		if strings.Contains(p.ID, "arxiv.org/api/errors") {
			return nil, errors.New("arXiv 查询失败")
		}
		id := strings.TrimPrefix(strings.TrimPrefix(p.ID, "https://arxiv.org/abs/"), "http://arxiv.org/abs/")
		m := paperID.FindStringSubmatch(id)
		published, err := time.Parse(time.RFC3339, p.Published)
		title := paperField(p.Title, 350)
		if err != nil || published.After(now) || now.Sub(published) > 90*24*time.Hour || m == nil || title == "" {
			continue
		}
		id = m[1]
		tags := []string{}
		if len(p.Authors) > 0 && p.Authors[0].Name != "" {
			author := paperField(p.Authors[0].Name, 35)
			if len(p.Authors) > 1 {
				author += " 等"
			}
			tags = append(tags, author)
		}
		out = append(out, Card{
			ID: id, Title: title, URL: "https://arxiv.org/abs/" + id, Source: source, Category: topic.Label,
			Summary: paperField(p.Summary, 3800), Metric: "arXiv " + id, Date: published.UnixMilli(), Tags: tags,
		})
	}
	return out, nil
}

// Serialize arXiv requests and leave a gap between them, even across devices.
var paperGate struct {
	sync.Mutex
	next time.Time
}

func paperData(query string) ([]byte, error) {
	if query == "" {
		return publicData("https://huggingface.co/api/daily_papers?limit=24")
	}
	paperGate.Lock()
	defer paperGate.Unlock()
	if pause := time.Until(paperGate.next); pause > 0 {
		time.Sleep(pause)
	}
	address := "https://export.arxiv.org/api/query?search_query=" + url.QueryEscape(query) + "&sortBy=submittedDate&sortOrder=descending&max_results=16"
	data, err := publicData(address)
	paperGate.next = time.Now().Add(3200 * time.Millisecond)
	return data, err
}

func collectPapers() (Board, error) {
	return paperBoard(nil, paperData, time.Now())
}

func paperBoard(topics []paperTopic, load func(string) ([]byte, error), now time.Time) (Board, error) {
	b := Board{AsOf: now.UnixMilli(), Items: []Card{}}
	limit := 6
	daily := len(topics) == 0
	if daily {
		topics = []paperTopic{{Label: "综合热门"}}
		limit = 24
		b.Note = "来自 Hugging Face Daily Papers，按来源顺序展示近 90 天的论文和原文摘要。"
	} else {
		b.Note = "arXiv 近 90 天投稿，每个方向最多 6 篇。按首次投稿日期排序，展示原文摘要。"
	}
	seen := map[string]bool{}
	var failed, empty []string
	for _, topic := range topics {
		data, err := load(topic.Query)
		var cards []Card
		if err == nil {
			cards, err = parsePapers(data, topic, now)
		}
		if err != nil {
			failed = append(failed, topic.Label)
			continue
		}
		if len(cards) == 0 {
			empty = append(empty, topic.Label)
		}
		n := 0
		for _, c := range cards {
			if seen[c.ID] {
				continue
			}
			seen[c.ID] = true
			b.Items = append(b.Items, c)
			n++
			if n == limit {
				break
			}
		}
	}
	if len(b.Items) == 0 && (daily || len(failed) > 0) {
		return Board{}, errors.New("暂时无法获取论文")
	}
	if len(failed) > 0 {
		b.Note += " 本轮获取失败的方向有 " + strings.Join(failed, "、") + "。"
	}
	if len(empty) > 0 {
		b.Note += " 近期无匹配的方向有 " + strings.Join(empty, "、") + "。"
	}
	if !daily {
		sort.SliceStable(b.Items, func(i, j int) bool { return b.Items[i].Date > b.Items[j].Date })
	}
	return b, nil
}
