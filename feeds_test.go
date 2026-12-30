package main

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestSources(t *testing.T) {
	for _, s := range sources {
		t.Run(s.ID, func(t *testing.T) {
			f, e := os.Open(".work/feeds/" + s.ID + ".xml")
			if e != nil {
				t.Skip("no local RSS fixture")
			}
			defer f.Close()
			feed, e := parseFeed(f, s)
			if e != nil {
				t.Fatal(e)
			}
			fmt.Println(s.ID, len(feed.Items), feed.Items[0].Title)
		})
	}
}
func TestLive(t *testing.T) {
	if os.Getenv("TEST_RSS") == "" {
		t.Skip("offline")
	}
	for _, s := range sources {
		t.Run(s.ID, func(t *testing.T) {
			t.Parallel()
			f, e := download(s)
			if e != nil {
				t.Fatal(e)
			}
			b, _ := json.Marshal(f)
			os.WriteFile(".work/"+s.ID+".json", b, 0600)
			fmt.Println(s.ID, len(f.Items), f.Items[0].Title)
		})
	}
}
func TestRejectInvalidItems(t *testing.T) {
	_, err := parseFeed(strings.NewReader(`<rss><item><title>untrusted</title><link>javascript:alert(1)</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item></rss>`), sources[0])
	if err == nil {
		t.Fatal("unsafe article accepted")
	}
	if summary("<b>hello</b> &amp; bye") != "hello & bye" {
		t.Fatal("markup in summary")
	}
}
func TestAccess(t *testing.T) {
	for _, tc := range []struct {
		path, key, host string
		code            int
		phone           bool
	}{
		{"/sources", "", "local", 200, false}, {"/sources", "", "other", 404, false},
		{"/control/status", "", "local", 403, false}, {"/control/status", "secret", "local", 200, false},
		{"/control/status", "secret", "local", 404, true}, {"/sources", "", "local", 404, true},
		{"/x/sources", "", "local", 200, true}, {"/x/control/status", "secret", "local", 404, true},
	} {
		prefix := "/"
		d := &desktop{key: "secret"}
		if tc.phone {
			prefix = "/x/"
			d = nil
		}
		req := httptest.NewRequest("GET", "http://"+tc.host+tc.path, nil)
		if strings.Contains(tc.path, "control") {
			req.Method = "POST"
		}
		req.Header.Set("Origin", "http://local")
		req.Header.Set("X-Zhiyu", tc.key)
		w := httptest.NewRecorder()
		server("local", prefix, d).Handler.ServeHTTP(w, req)
		if w.Code != tc.code {
			t.Errorf("%v code: %d", tc, w.Code)
		}
	}
}

func TestMobileAssets(t *testing.T) {
	srv := server("device:17629", "/random-path/", nil)
	for _, asset := range []string{"", "app.js", "style.css", "icons.js", "logo.svg", "plane.svg", "coast.png", "touch.png", "sources"} {
		req := httptest.NewRequest("GET", "http://device:17629/random-path/"+asset, nil)
		w := httptest.NewRecorder()
		srv.Handler.ServeHTTP(w, req)
		if w.Code != 200 || w.Body.Len() == 0 {
			t.Fatal(asset, w.Code)
		}
	}
}
func TestParse(t *testing.T) {
	feed, err := parseFeed(strings.NewReader(`<rss><channel><item><title>AI 科技快讯</title><description><![CDATA[<b>文本</b> <img src="https://img.ithome.com/example.jpg"/>]]></description><link>https://example.org/a</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item></channel></rss>`), sources[0])
	if err != nil || len(feed.Items) != 1 {
		t.Fatal(err)
	}
	a := feed.Items[0]
	if a.Topic != "ai" || a.Summary != "文本" || a.Date != 1704067200000 || a.Image == "" {
		t.Fatal(a)
	}
}
