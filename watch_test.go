package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func testWatch(t *testing.T, root string, remote bool) watchConfig {
	t.Helper()
	c := watchConfig{Directory: "local", Title: "展馆动态", Source: "https://example.org/events/", Aliases: []string{"展馆"}, AllowedHosts: []string{"news.example.org"}}
	if remote {
		c.Match = []string{"展馆", "开放|开馆"}
		c.Exclude = "取消|延期"
		c.Since = time.Now().AddDate(0, 0, -3).Format(time.DateOnly)
	}
	if err := writeWatch(root, "config.json", c); err != nil {
		t.Fatal(err)
	}
	return c
}
func TestWatchEmpty(t *testing.T) {
	root := t.TempDir()
	for _, op := range []string{"status", "check"} {
		s, err := runWatch(context.Background(), root, op, nil)
		if err != nil || s.Enabled || s.Configured || s.Result != nil || s.Checked != "" {
			t.Fatal(s, err)
		}
	}
	if _, err := runWatch(context.Background(), root, "on", nil); err == nil {
		t.Fatal("empty configuration was enabled")
	}
	if files, err := os.ReadDir(root); err != nil || len(files) > 0 {
		t.Fatal("wrote files before configuration")
	}
}
func TestWatchStorage(t *testing.T) {
	root := t.TempDir()
	testWatch(t, root, false)
	call := func(op, data string) watchStatus {
		t.Helper()
		s, err := runWatch(context.Background(), root, op, strings.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	if s := call("status", ""); !s.Configured || s.Enabled || s.Remote || s.Result != nil {
		t.Fatal(s)
	}
	if !call("on", "").Enabled {
		t.Fatal("enable")
	}
	if s := call("check", ""); s.Checked == "" || s.Warning != "" || s.Result != nil {
		t.Fatal(s)
	}
	n := watchNotice{Title: "展馆新安排", Published: time.Now().Format(time.DateOnly), URL: "https://news.example.org/details", People: []watchPerson{{"示例甲", "示例单位", "开放日"}}}
	b, _ := json.Marshal(n)
	for _, data := range []string{strings.Replace(string(b), "news.example.org", "other.example.org", 1), strings.Replace(string(b), "https:", "http:", 1), strings.Replace(string(b), "示例甲", "", 1), string(b) + "{}", strings.Repeat(" ", 300001)} {
		if _, err := runWatch(context.Background(), root, "import", strings.NewReader(data)); err == nil {
			t.Fatal("invalid import")
		}
	}
	call("import", string(b))
	if call("off", "").Enabled || call("status", "").Enabled {
		t.Fatal("failed to pause")
	}
	if _, err := runWatch(context.Background(), root, "import", strings.NewReader(string(b))); err == nil {
		t.Fatal("paused import")
	}
	call("on", "")
	if s := call("check", ""); s.Result == nil || len(s.Result.People) != 1 || s.Result.People[0].Name != "示例甲" {
		t.Fatal(s)
	}
}
func TestWatchExistingFiles(t *testing.T) {
	root := t.TempDir()
	c := testWatch(t, root, true)
	dir := filepath.Join(root, c.Directory)
	day := time.Now().Format(time.DateOnly)
	n := watchNotice{Title: "展馆开放", Published: day, URL: c.Source + day + "/details"}
	// Copied index flags cannot override the independent local switch.
	if err := writeWatch(dir, "index.json", map[string]any{"Enabled": true, "Result": n}); err != nil {
		t.Fatal(err)
	}
	if s, err := runWatch(context.Background(), root, "check", nil); err != nil || s.Enabled || s.Result == nil || len(s.Result.People) != 0 {
		t.Fatal(s, err)
	}
	if err := writeWatch(dir, "enabled.json", true); err != nil {
		t.Fatal(err)
	}
	n.People = []watchPerson{{Name: "示例乙"}}
	if err := writeWatch(dir, "verified.json", n); err != nil {
		t.Fatal(err)
	}
	s, err := runWatch(context.Background(), root, "check", nil)
	if err != nil || !s.Enabled || !s.Remote || s.Result == nil || len(s.Result.People) != 1 {
		t.Fatal(s, err)
	}
}
func TestWatchHTML(t *testing.T) {
	c := testWatch(t, t.TempDir(), true)
	if err := c.prepare(); err != nil {
		t.Fatal(err)
	}
	day := time.Now().Format(time.DateOnly)
	link := func(date, title string) string { return `<a href="/events/` + date + `/about">` + title + `</a>` }
	raw := link(c.Since, "展馆开放") + link(day, "延期展馆开放") + link(day, "展馆 <b>开馆</b>") + link(day, "其他开放")
	n, err := c.find(raw)
	if err != nil || n == nil || n.URL != c.Source+day+"/about" || n.Title != "展馆 开馆" || len(n.People) != 0 {
		t.Fatal(n, err)
	}
	for _, html := range []string{link(day, "其他消息"), link(day, "展馆开放取消"), link(time.Now().AddDate(0, 0, 1).Format(time.DateOnly), "展馆开放"), link(time.Now().AddDate(0, 0, -5).Format(time.DateOnly), "展馆开放"), strings.Replace(link(day, "展馆开放"), "/events/", "https://other.example.org/", 1)} {
		if n, err := c.find(html); err != nil || n != nil {
			t.Fatal(n, err)
		}
	}
	if _, err := c.find("empty"); err == nil {
		t.Fatal("missing dates must produce a warning")
	}
}
func TestWatchRejectUnsafeConfig(t *testing.T) {
	c := testWatch(t, t.TempDir(), false)
	for _, raw := range []string{"file:///tmp/a", "http://example.org", "https://127.0.0.1/", "https://[::1]/", "https://example.org:8080", "https://localhost", "https://host.local", "https://x@news.example.org", "https://example.org/%2e%2e/data", "https://example.org/?token=private"} {
		candidate := c
		candidate.Source = raw
		if candidate.prepare() == nil {
			t.Fatal(raw)
		}
	}
	for _, rule := range []string{"", ".*", "[", strings.Repeat("a", 513)} {
		candidate := c
		candidate.Match = []string{rule}
		if candidate.prepare() == nil {
			t.Fatal("accepted invalid match rule")
		}
	}
	for _, dir := range []string{"..", "a/b", "/tmp", ""} {
		candidate := c
		candidate.Directory = dir
		if candidate.prepare() == nil {
			t.Fatal(dir)
		}
	}
	for _, raw := range []string{"::1", "127.0.0.1", "192.168.0.2", "172.16.1.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "0.1.2.3", "203.0.113.1", "224.0.0.1", "240.0.0.1"} {
		if watchPublic(netip.MustParseAddr(raw)) {
			t.Fatal(raw)
		}
	}
	if !watchPublic(netip.MustParseAddr("1.1.1.1")) {
		t.Fatal("public address rejected")
	}
}
func TestWatchImportIsLocalOnly(t *testing.T) {
	d := desktop{key: "test"}
	r := httptest.NewRequest(http.MethodPost, "http://localhost/control/watch/import", nil)
	r.Header.Set("Origin", "http://localhost")
	r.Header.Set("X-Zhiyu", "test")
	response := httptest.NewRecorder()
	d.control(response, r)
	if response.Code != http.StatusNotFound {
		t.Fatal("web import exposed")
	}
}
