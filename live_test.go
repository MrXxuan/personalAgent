package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestBuiltIn(t *testing.T) {
	for k := range boards {
		for _, prefix := range []string{"/", "/test/"} {
			srv := server("device", prefix, nil)
			w := httptest.NewRecorder()
			r := httptest.NewRequest("GET", "http://device"+prefix+"board/"+k, nil)
			srv.Handler.ServeHTTP(w, r)
			var board Board
			if err := json.Unmarshal(w.Body.Bytes(), &board); err != nil || w.Code != 200 || board.Note == "" {
				t.Fatal(k, w.Code, err)
			}
			if k == "papers" {
				if board.Items == nil || len(board.Items) != 0 || board.AsOf != 0 {
					t.Fatal("paper snapshot must not include a preset reading list")
				}
				continue
			}
			if len(board.Items) == 0 || board.AsOf <= 0 {
				t.Fatal("missing board sample", k)
			}
			for _, c := range board.Items {
				u, err := url.Parse(c.URL)
				if err != nil || u.Scheme != "https" || u.Host == "" || c.Title == "" || c.Category == "" {
					t.Errorf("bad record: %+v", c)
				}
			}
		}
	}
}

func TestPrivatePaperBoards(t *testing.T) {
	client := strings.Repeat("a", 32)
	body := `{"topics":[{"label":"测试","query":"sample"}]}`
	topics, err := readPaperTopics(strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	own := paperDataset(client, topics)
	if own == paperDataset(strings.Repeat("b", 32), topics) ||
		own == paperDataset(client, []paperTopic{{"测试", paperQuery("other")}}) ||
		own == paperDataset(client, []paperTopic{{"新名称", topics[0].Query}}) ||
		own == boards["papers"] {
		t.Fatal("private paper cache reused for another client, query or label")
	}
	calls := 0
	own.last = time.Time{}
	own.load = func() (Board, error) {
		calls++
		return Board{AsOf: time.Now().UnixMilli(), Items: []Card{{Title: "test result"}}}, nil
	}
	post := func(prefix, mode, payload, origin, typ, id string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "http://device"+prefix+"board/papers?sync="+mode, strings.NewReader(payload))
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", typ)
		r.Header.Set("X-Paper-Client", id)
		server("device", prefix, nil).Handler.ServeHTTP(w, r)
		return w
	}
	const origin, content = "http://device", "application/json; charset=utf-8"
	for _, invalid := range []struct {
		mode, payload, origin, typ, id string
		status                         int
	}{
		{"1", body, "http://other", content, client, http.StatusForbidden},
		{"1", body, origin, "text/plain", client, http.StatusUnsupportedMediaType},
		{"1", body, origin, content, "", http.StatusBadRequest},
		{"1", body, origin, content, strings.Repeat("z", 32), http.StatusBadRequest},
		{"", body, origin, content, client, http.StatusBadRequest},
		{"1", "{}", origin, content, client, http.StatusBadRequest},
		{"1", body + strings.Repeat(" ", 8200), origin, content, client, http.StatusBadRequest},
	} {
		if w := post("/", invalid.mode, invalid.payload, invalid.origin, invalid.typ, invalid.id); w.Code != invalid.status {
			t.Errorf("invalid request got %d, want %d", w.Code, invalid.status)
		}
	}
	if calls != 0 {
		t.Fatal("validation must precede network access")
	}
	for prefix, mode := range map[string]string{"/": "1", "/phone/": "normal"} {
		w := post(prefix, mode, body, origin, content, client)
		if w.Code != 200 || !strings.Contains(w.Body.String(), "test result") {
			t.Fatal("paper response", w.Code, w.Body.String())
		}
	}
	if calls != 1 {
		t.Fatal("expected cached results")
	}
	own.last = time.Time{}
	own.load = func() (Board, error) { return Board{}, errors.New("offline") }
	w := post("/", "force", body, origin, content, client)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"Stale":true`) || !strings.Contains(w.Body.String(), "test result") {
		t.Fatal("private refresh failure lost cache")
	}
	own.last = time.Time{}
	own.load = func() (Board, error) { return Board{Items: []Card{}}, nil }
	w = post("/", "1", body, origin, content, client)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"Items":[]`) || !strings.Contains(w.Body.String(), `"Stale":false`) {
		t.Fatal("empty query must not fall back to shared data")
	}
	if b, _ := boards["papers"].snapshot("papers"); len(b.Items) > 0 {
		t.Fatal("private search leaked to shared snapshot")
	}
}
func TestCoalescingAndCache(t *testing.T) {
	d := &dataset{ttl: time.Hour}
	var runs atomic.Int32
	d.load = func() (Board, error) {
		runs.Add(1)
		return Board{AsOf: time.Now().UnixMilli(), Items: []Card{{Category: "AI", Title: "test"}}}, nil
	}
	var wg sync.WaitGroup
	for j := 0; j < 6; j++ {
		wg.Add(1)
		go func() { defer wg.Done(); d.update(false) }()
	}
	wg.Wait()
	if runs.Load() != 1 {
		t.Fatal("duplicate requests")
	}
	d.last = time.Time{}
	d.load = func() (Board, error) { return Board{}, errors.New("offline") }
	d.update(false)
	b, stale := d.snapshot("jobs")
	if !stale || b.Items[0].Title != "test" {
		t.Fatal("cache discarded")
	}
}
func TestOnlyDesktopCanAnalyze(t *testing.T) {
	for _, tc := range []struct {
		path, origin string
		phone        bool
		want         int
	}{
		{"/s/control/analysis", "http://device", true, 404}, {"/control/analysis", "http://different", false, 403},
	} {
		prefix := "/"
		d := &desktop{key: "s"}
		if tc.phone {
			prefix = "/s/"
			d = nil
		}
		r := httptest.NewRequest("POST", "http://device"+tc.path, strings.NewReader("{}"))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-Zhiyu", "s")
		w := httptest.NewRecorder()
		server("device", prefix, d).Handler.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%s: got %d", tc.path, w.Code)
		}
	}
}
