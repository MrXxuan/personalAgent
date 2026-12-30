package main

import (
	"encoding/xml"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

type Source struct{ ID, Name, Topic, URL string }

var sources = []Source{
	{"ithome", "IT之家", "tech", "https://www.ithome.com/rss/"},
	{"qbit", "量子位", "ai", "https://www.qbitai.com/feed"},
	{"ifanr", "爱范儿", "tech", "https://www.ifanr.com/feed"},
	{"sspai", "少数派", "tools", "https://sspai.com/feed"},
	{"cn", "中新网 · 即时", "news", "https://www.chinanews.com.cn/rss/scroll-news.xml"},
	{"global", "中新网 · 国际", "global", "https://www.chinanews.com.cn/rss/world.xml"},
	{"finance", "中新网 · 财经", "biz", "https://www.chinanews.com.cn/rss/finance.xml"},
	{"openai", "OpenAI", "ai", "https://openai.com/news/rss.xml"},
	{"arstechnica", "Ars Technica", "science", "https://feeds.arstechnica.com/arstechnica/science"},
	{"science", "ScienceDaily", "science", "https://www.sciencedaily.com/rss/top/science.xml"},
}

type Article struct {
	Title, URL, Summary, Image, Source, Topic string
	Date                                      int64
}
type Feed struct {
	Fetched int64
	Items   []Article
}
type Item struct {
	Title       string `xml:"title"`
	Link        string `xml:"link"`
	Description string `xml:"description"`
	Published   string `xml:"pubDate"`
	Image       string `xml:"image"`
	Thumbnail   struct {
		URL string `xml:"url,attr"`
	} `xml:"thumbnail"`
}

var (
	pic      = regexp.MustCompile(`(?i)<img[^>]*?\ssrc=["']([^"']+)`)
	tags     = regexp.MustCompile(`<[^>]+>`)
	sales    = regexp.MustCompile(`(?i)京东|优惠券|天猫|领券|券后|秒杀|下单立减|直降至|淘宝闪购|百亿补贴|红包攻略|活动价|满减|限时免费领`)
	ai       = regexp.MustCompile(`(?i)\bAI\b|人工智能|机器人|神经网络|智能体|GPT|大模型|OpenAI|Claude|深度学习|Gemini|DeepSeek|Anthropic|生成式|机器学习|智能驾驶|具身智能|LLM|算法模型|语言模型|豆包|千问|通义|智能助手|智谱|文心一言`)
	research = regexp.MustCompile(`量子|天文|航天|太空|卫星|物理学|科学家|天体|黑洞|火星|宇宙|月球|粒子|核聚变|超导`)
)

func clean(s string) string {
	return strings.Join(strings.Fields(html.UnescapeString(tags.ReplaceAllString(s, " "))), " ")
}
func summary(s string) string {
	s = strings.Split(clean(s), "#欢迎关注")[0]
	s = strings.TrimSpace(strings.TrimSuffix(s, "查看全文"))
	r := []rune(s)
	if len(r) <= 230 {
		return s
	}
	for i := 219; i >= 95; i-- {
		if strings.ContainsRune("。！？.!", r[i]) {
			return string(r[:i+1])
		}
	}
	return string(r[:220]) + "…"
}
func isWeb(s string) bool {
	u, err := url.Parse(s)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil
}
func publishDate(s string) int64 {
	for _, f := range []string{time.RFC1123Z, time.RFC1123, time.RFC3339, time.RFC822Z, "Mon, 2 Jan 2006 15:04:05 -0700", "Mon, 2 Jan 2006 15:04:05 MST"} {
		s = strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(s), " EST", " -0500"), " EDT", " -0400")
		if t, err := time.Parse(f, s); err == nil {
			return t.UnixMilli()
		}
	}
	return 0
}
func parseFeed(data io.Reader, src Source) (Feed, error) {
	dec := xml.NewDecoder(io.LimitReader(data, 4<<20))
	out := Feed{Fetched: time.Now().UnixMilli()}
	for len(out.Items) < 55 {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return Feed{}, err
		}
		el, ok := tok.(xml.StartElement)
		if !ok || el.Name.Local != "item" {
			continue
		}
		var i Item
		if err := dec.DecodeElement(&i, &el); err != nil {
			return Feed{}, err
		}
		title := clean(i.Title)
		link := strings.TrimSpace(i.Link)
		t := publishDate(i.Published)
		if title == "" || !isWeb(link) || t == 0 || t > out.Fetched+5*60*1000 || (src.ID == "ithome" && sales.MatchString(title)) {
			continue
		}
		image := i.Image
		if image == "" {
			image = i.Thumbnail.URL
		}
		if p := pic.FindStringSubmatch(i.Description); image == "" && len(p) > 1 {
			image = html.UnescapeString(p[1])
		}
		if !isWeb(image) || !(strings.HasPrefix(image, "https://img.ithome.com/") || strings.HasPrefix(image, "https://s3.ifanr.com/") || strings.HasPrefix(image, "https://cdn.arstechnica.net/")) {
			image = ""
		}
		topic := src.Topic
		if ai.MatchString(title) {
			topic = "ai"
		} else if research.MatchString(title) {
			topic = "science"
		}
		if src.ID == "ifanr" {
			link = strings.Split(link, "?utm_source=")[0]
		}
		out.Items = append(out.Items, Article{title, link, summary(i.Description), image, src.ID, topic, t})
	}
	if len(out.Items) == 0 {
		return Feed{}, fmt.Errorf("empty RSS")
	}
	return out, nil
}

var client = &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
	if len(via) > 3 || req.URL.Scheme != "https" || req.URL.Host != via[0].URL.Host {
		return http.ErrUseLastResponse
	}
	return nil
}}

type feedCache struct {
	sync.Mutex
	feed    Feed
	lastTry time.Time
	err     error
}

var cache sync.Map

func getFeed(src Source) (Feed, error) {
	value, _ := cache.LoadOrStore(src.ID, &feedCache{})
	c := value.(*feedCache)
	c.Lock()
	defer c.Unlock()
	if time.Since(c.lastTry) < 45*time.Second {
		return c.feed, c.err
	}
	c.lastTry = time.Now()
	c.feed, c.err = download(src)
	return c.feed, c.err
}
func download(src Source) (Feed, error) {
	req, err := http.NewRequest("GET", src.URL, nil)
	if err != nil {
		return Feed{}, err
	}
	req.Header.Set("Accept", "application/rss+xml, application/xml, text/xml, */*")
	req.Header.Set("User-Agent", "PersonalBrief/0.2 RSS Reader")
	res, err := client.Do(req)
	if err != nil {
		return Feed{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return Feed{}, fmt.Errorf("RSS status %v", res.StatusCode)
	}
	return parseFeed(res.Body, src)
}
