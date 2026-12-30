package main

import (
	"bytes"
	"encoding/xml"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

const articleBudget = 12000

type articleExcerpt struct {
	Text      string `json:"text"`
	Sections  int    `json:"sections"`
	Truncated bool   `json:"truncated"`
}

func writeArticle(w http.ResponseWriter, r *http.Request) {
	fail := func(message string) { jsonReply(w, map[string]string{"error": message}) }
	q, err := url.ParseQuery(r.URL.RawQuery)
	id := q.Get("id")
	if err != nil || len(q) != 1 || len(q["id"]) != 1 || len(id) > 16 || !paperID.MatchString(id) ||
		id[2:4] < "01" || id[2:4] > "12" || strings.Contains(id, "v0") {
		fail("请提供有效的 arXiv 论文编号。")
		return
	}
	data, err := loadArticle(r, id)
	if err != nil {
		fail("暂时获取不到这篇论文的 arXiv 网页版，可使用摘要或导入本地文件。")
		return
	}
	result := extractArticle(data, id)
	if result.Sections == 0 {
		fail("未能从 arXiv 网页提取正文段落，可使用摘要或导入本地文件。")
		return
	}
	jsonReply(w, result)
}

// The source URL is built locally. publicData only follows HTTPS redirects
// on the original host. Never retry an unversioned request with an older v1.
func loadArticle(r *http.Request, id string) ([]byte, error) {
	paperGate.Lock()
	defer paperGate.Unlock()
	if wait := time.Until(paperGate.next); wait > 0 {
		select {
		case <-r.Context().Done():
			return nil, r.Context().Err()
		case <-time.After(wait):
		}
	}
	if err := r.Context().Err(); err != nil {
		return nil, err
	}
	data, err := publicData("https://arxiv.org/html/" + id)
	paperGate.next = time.Now().Add(3200 * time.Millisecond)
	return data, err
}

var (
	articleStart = regexp.MustCompile(`(?i)<article\b`)
	articleEnd   = regexp.MustCompile(`(?i)</article\s*>`)
	articleID    = regexp.MustCompile(`(?i)arxiv:\s*([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)\b`)
	articleOmit  = regexp.MustCompile(`(?i)\b(references|bibliography|acknowledg[e]?ments?|funding|author contributions|competing interests)\b|参考文献|致谢`)
	articleKey   = regexp.MustCompile(`(?i)introduc|motivation|problem|method|approach|framework|design|model|experiment|result|evaluat|dataset|analys|ablation|discussion|conclu|引言|问题|方法|模型|实验|结果|结论`)
	articleLimit = regexp.MustCompile(`(?i)limitation|failure|caveat|局限|限制|不足`)
)

type articleSection struct {
	title string
	parts []string
	rank  int
}

// arXiv HTML is LaTeXML output. Work only inside the article and collect
// visible paragraphs under headings. Skip bibliography, not later appendices.
func extractArticle(data []byte, id string) articleExcerpt {
	start := articleStart.FindIndex(data)
	if start == nil {
		return articleExcerpt{}
	}
	if mark := articleID.FindSubmatch(data[:start[0]]); mark != nil {
		actual := strings.ToLower(string(mark[1]))
		base, _, _ := strings.Cut(actual, "v")
		if actual != id && base != id {
			return articleExcerpt{}
		}
	}
	data = data[start[0]:]
	end := articleEnd.FindIndex(data)
	if end == nil {
		return articleExcerpt{}
	}
	dec := xml.NewDecoder(bytes.NewReader(data[:end[1]]))
	dec.Strict, dec.AutoClose, dec.Entity = false, xml.HTMLAutoClose, xml.HTMLEntity
	var sections []articleSection
	var field, parent string
	var line strings.Builder
	var current *articleSection
	appendix := false
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return articleExcerpt{}
		}
		switch t := tok.(type) {
		case xml.StartElement:
			name := strings.ToLower(t.Name.Local)
			var class, alt string
			for _, a := range t.Attr {
				switch a.Name.Local {
				case "class":
					class = a.Value
				case "alttext":
					alt = a.Value
				}
			}
			if strings.Contains(class, "ltx_appendix") {
				appendix = true
			}
			switch {
			case strings.Contains(class, "ltx_bibliography"), strings.Contains(class, "ltx_toc"),
				strings.Contains(class, "ltx_abstract"), strings.Contains(class, "ltx_note"),
				name == "nav", name == "aside", name == "footer", name == "script", name == "style",
				name == "table", name == "figure", name == "svg", name == "cite", name == "annotation":
				if dec.Skip() != nil {
					return articleExcerpt{}
				}
			case name == "math" && alt != "":
				line.WriteString(paperField(alt, 80))
				if dec.Skip() != nil {
					return articleExcerpt{}
				}
			case name == "br":
				line.WriteByte(' ')
			case name == "p" || (len(name) == 2 && name[0] == 'h' && name[1] >= '2' && name[1] <= '6'):
				field = name
				line.Reset()
			}
		case xml.CharData:
			if field != "" {
				line.Write(t)
			}
		case xml.EndElement:
			if field == "" || !strings.EqualFold(t.Name.Local, field) {
				continue
			}
			content := strings.Join(strings.Fields(line.String()), " ")
			if field == "p" {
				if current != nil && content != "" {
					current.parts = append(current.parts, content)
				}
			} else {
				if field == "h2" {
					parent = content
				}
				current = nil
				context := parent + " " + content
				if content != "" && !articleOmit.MatchString(context) && !strings.EqualFold(content, "Abstract") {
					rank := 1
					if articleLimit.MatchString(content) || (!appendix && field == "h2" && articleKey.MatchString(content)) {
						rank = -1
					} else if articleLimit.MatchString(context) || (!appendix && articleKey.MatchString(context)) {
						rank = 0
					} else if appendix || strings.Contains(strings.ToLower(context), "related work") {
						rank = 2
					}
					sections = append(sections, articleSection{title: paperField(content, 120), rank: rank})
					current = &sections[len(sections)-1]
				}
			}
			field = ""
		}
	}
	return selectArticleSections(sections)
}

// Prefer complete sentences over a hard cut in the middle of a claim or number.
func clipArticleSection(body string, limit int) string {
	if limit < 1 {
		return ""
	}
	r := []rune(body)
	if len(r) <= limit {
		return body
	}
	for i := limit - 2; i >= limit/2; i-- {
		if strings.ContainsRune("。！？\n", r[i]) || (strings.ContainsRune(".!?", r[i]) && r[i+1] == ' ') {
			return strings.TrimSpace(string(r[:i+1])) + "…"
		}
	}
	for i := limit - 1; i >= limit*3/4; i-- {
		if r[i] == ' ' {
			return string(r[:i]) + "…"
		}
	}
	return string(r[:limit-1]) + "…"
}

// Distribute space among important sections before spending any on long
// background sections. Restore source order and cap by Unicode scalar count.
func selectArticleSections(sections []articleSection) articleExcerpt {
	var indices []int
	for i, section := range sections {
		if len(section.parts) > 0 {
			indices = append(indices, i)
		}
	}
	sort.SliceStable(indices, func(i, j int) bool { return sections[indices[i]].rank < sections[indices[j]].rank })
	var result articleExcerpt
	var chosen []int
	space, intended := articleBudget, 0
	for _, index := range indices {
		s := sections[index]
		if len(chosen) >= 24 || (intended >= articleBudget && s.rank > 0) {
			result.Truncated = true
			break
		}
		space -= utf8.RuneCountInString(s.title) + 5
		intended += utf8.RuneCountInString(strings.Join(s.parts, "\n"))
		chosen = append(chosen, index)
	}
	sort.Ints(chosen)
	var pieces []string
	for i, index := range chosen {
		s := sections[index]
		body := strings.Join(s.parts, "\n")
		limit := space / (len(chosen) - i)
		if utf8.RuneCountInString(body) > limit {
			result.Truncated = true
			body = clipArticleSection(body, limit)
		}
		space -= utf8.RuneCountInString(body)
		pieces = append(pieces, "【"+s.title+"】\n"+body)
	}
	result.Text = strings.Join(pieces, "\n\n")
	result.Sections = len(pieces)
	return result
}
