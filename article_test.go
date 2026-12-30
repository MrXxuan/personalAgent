package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func TestArticleExtraction(t *testing.T) {
	id := fmt.Sprintf("%02d%02d.%05d", 80, 1, 10)
	doc := []byte("arXiv:" + id + "v2" + `
	<nav><p>Outside</p></nav><article class="ltx_document">
	<h1>Document</h1><div class="ltx_abstract"><h6>Abstract</h6><p>Summary</p></div>
	<section><h2><span>1 </span>Problem</h2>
	<nav><p>navigation</p></nav><script>avoid()</script>
	<p>The <b>main</b> question &amp; context.<cite>citations</cite></p></section>
	<section><h2>Methods</h2><h3>Data</h3><p>Each sample has <math alttext="x"><mi>wrong</mi></math> observations.</p>
	<figure><p>No figure text</p></figure><table><tr><td><p>No cell</p></td></tr></table></section>
	<section class="ltx_bibliography"><h2>References</h2><p>Reference</p></section>
	<section class="ltx_appendix"><h2>Limitations</h2><p>Further validation needed.</p></section>
	</article><footer><p>Footer</p></footer>`)
	for _, version := range []string{id, id + "v2"} {
		got := extractArticle(doc, version)
		want := "【1 Problem】\nThe main question & context.\n\n【Data】\nEach sample has x observations.\n\n【Limitations】\nFurther validation needed."
		if got.Text != want || got.Sections != 3 || got.Truncated {
			t.Fatal(got)
		}
	}
	if extractArticle(doc, id+"v1").Text != "" || extractArticle(doc, id+"0").Text != "" {
		t.Fatal("wrong document or version accepted")
	}
	for _, raw := range []string{
		"<html><h2>Error</h2><p>Try later</p></html>",
		"<article><h6>Abstract</h6><p>Only an abstract</p></article>",
		"<article><h2>References</h2><p>References only</p></article>",
		"<article><h2>Method</h2><p>Unexpected end</p>",
	} {
		if extractArticle([]byte(raw), id).Text != "" {
			t.Fatal("invalid source accepted")
		}
	}
}

func TestArticleBudget(t *testing.T) {
	if got := clipArticleSection("样本来自八个地区。温度为二十摄氏度。", 14); got != "样本来自八个地区。…" {
		t.Fatal("expected sentence boundary", got)
	}
	var b strings.Builder
	b.WriteString("<article>")
	for _, title := range []string{"Introduction", "Related Work", "Methods", "Experiments", "Results", "Limitations"} {
		fmt.Fprintf(&b, "<h2>%s</h2><p>%s</p>", title, strings.Repeat("样本🌙", 4500))
	}
	b.WriteString("</article>")
	got := extractArticle([]byte(b.String()), "")
	if !got.Truncated || utf8.RuneCountInString(got.Text) > articleBudget || !utf8.ValidString(got.Text) || got.Sections != 5 {
		t.Fatal("invalid excerpt", got.Sections, utf8.RuneCountInString(got.Text))
	}
	if !strings.Contains(got.Text, "Limitations") || strings.Contains(got.Text, "Related Work") {
		t.Fatal("high-priority sections missing")
	}
}

type articleTransport func(*http.Request) (*http.Response, error)

func (f articleTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestArticleHandler(t *testing.T) {
	id := fmt.Sprintf("%02d%02d.%05d", 80, 1, 11)
	previous, next := publicClient.Transport, paperGate.next
	defer func() { publicClient.Transport, paperGate.next = previous, next }()
	paperGate.next = time.Time{}
	calls := 0
	publicClient.Transport = articleTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.String() != "https://arxiv.org/html/"+id+"v2" || r.Method != "GET" {
			t.Fatal("unexpected request")
		}
		if calls == 1 {
			doc := "<article><h2>Methods</h2><p>Sample.</p></article>"
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(doc))}, nil
		}
		return &http.Response{StatusCode: 302, Header: http.Header{"Location": {"https://other.invalid/path"}}, Body: http.NoBody}, nil
	})
	request := func(query string) string {
		w := httptest.NewRecorder()
		writeArticle(w, httptest.NewRequest("POST", "http://device/control/article?"+query, nil))
		return w.Body.String()
	}
	for _, bad := range []string{"", "id=bad", "id=https://other.invalid", "id=..%2Fbad", "id=" + id + "v0",
		"id=" + id + "&id=" + id, "id=" + id + "&url=https://other.invalid", "id=" + id + "%23fragment"} {
		if !strings.Contains(request(bad), `"error"`) {
			t.Fatal("invalid ID accepted")
		}
	}
	if calls != 0 || !strings.Contains(request("id="+id+"v2"), `"sections":1`) || calls != 1 {
		t.Fatal("unexpected fetch")
	}
	if time.Until(paperGate.next) < 2*time.Second {
		t.Fatal("missing throttling")
	}
	paperGate.next = time.Time{}
	if !strings.Contains(request("id="+id+"v2"), `"error"`) || calls != 2 {
		t.Fatal("followed out-of-domain redirect")
	}
}

// Explicit opt-in for a live public article. No paper ID is embedded here.
func TestArticlePublic(t *testing.T) {
	id := os.Getenv("TEST_ARTICLE_ID")
	if id == "" {
		t.Skip("set TEST_ARTICLE_ID to check a public arXiv HTML page")
	}
	var excerpt articleExcerpt
	w := httptest.NewRecorder()
	writeArticle(w, httptest.NewRequest("POST", "http://device/control/article?id="+url.QueryEscape(id), nil))
	if err := json.Unmarshal(w.Body.Bytes(), &excerpt); err != nil {
		t.Fatal(err)
	}
	n := utf8.RuneCountInString(excerpt.Text)
	t.Logf("%d sections, %d characters, truncated=%v", excerpt.Sections, n, excerpt.Truncated)
	if excerpt.Sections < 2 || n == 0 || n > articleBudget {
		t.Fatal("no usable article excerpt")
	}
}
