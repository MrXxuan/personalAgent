package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

const (
	testVideoKey    = "fake-key-012345"
	testVideoCreate = `{"action":"create","provider":"seedance","model":"","key":"fake-key-012345","prompt":"落日","seconds":6,"confirmed":true}`
	testArkQuery    = `{"action":"query","provider":"seedance","key":"fake-key-012345","id":"cgt-2026001-abc"}`
	testMiniQuery   = `{"action":"query","provider":"minimax","key":"fake-key-012345","id":"115334141465231360"}`
	miniResult      = `{"base_resp":{"status_code":0},"task_id":"115334141465231360","status":"Success","file_id":"905001002003004005"}`
)

type mockVideoTransport func(*http.Request) (*http.Response, error)

func (f mockVideoTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestCloudVideoControl(t *testing.T) {
	const local = "http://localhost"
	for _, tc := range []struct {
		desktop         *desktop
		origin, session string
		code            int
	}{
		{&desktop{key: "local-session"}, local, "local-session", 200},
		{&desktop{key: "local-session"}, local, "", 403},
		{&desktop{key: "local-session"}, "null", "local-session", 403},
		{&desktop{key: "local-session"}, "https://example.com", "local-session", 403},
		{nil, local, "local-session", 404},
	} {
		r := httptest.NewRequest("POST", local+"/control/video", strings.NewReader("{}"))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-Zhiyu", tc.session)
		w := httptest.NewRecorder()
		server("localhost", "/", tc.desktop).Handler.ServeHTTP(w, r)
		if w.Code != tc.code || (w.Code == 200 && !strings.Contains(w.Body.String(), "API Key")) {
			t.Fatalf("unexpected video route result: %v", w.Code)
		}
	}
}

type videoStep struct {
	method, endpoint, wantJSON string
	code                       int
	body                       string
}

// 所有上游请求只进入内存模拟。意外的额外请求、重放或重定向都会导致测试失败。
func simulateVideo(t *testing.T, data string, steps ...videoStep) cloudVideoResult {
	t.Helper()
	req := httptest.NewRequest("POST", "/control/video", strings.NewReader(data))
	req.Header.Set("X-Zhiyu", "local-session")
	req.Header.Set("Cookie", "local-cookie")
	w := httptest.NewRecorder()
	calls := 0
	serveCloudVideo(w, req, mockVideoTransport(func(r *http.Request) (*http.Response, error) {
		if calls >= len(steps) {
			t.Fatal("unexpected extra API request")
		}
		s := steps[calls]
		calls++
		if r.Method != s.method || r.URL.String() != s.endpoint {
			t.Fatalf("wrong endpoint or method: %v %v", r.Method, r.URL)
		}
		if r.Header.Get("Authorization") != "Bearer "+testVideoKey || r.Header.Get("Cookie") != "" || r.Header.Get("X-Zhiyu") != "" {
			t.Fatal("wrong or forwarded credentials")
		}
		if _, ok := r.Context().Deadline(); !ok {
			t.Fatal("no deadline")
		}
		if s.method == "POST" {
			if r.GetBody != nil || r.Header.Get("Content-Type") != "application/json" {
				t.Fatal("replayable request or wrong content type")
			}
			var got, want any
			if json.NewDecoder(r.Body).Decode(&got) != nil || json.Unmarshal([]byte(s.wantJSON), &want) != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("unexpected provider payload %v", got)
			}
		} else if r.Body != nil {
			t.Fatal("unexpected query body")
		}
		if s.code == 0 {
			return nil, errors.New("private-provider-error " + testVideoKey)
		}
		headers := http.Header{"Location": {"https://elsewhere.example/redirect"}}
		return &http.Response{StatusCode: s.code, Header: headers, Body: io.NopCloser(strings.NewReader(s.body))}, nil
	}))
	if calls != len(steps) || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("unexpected call count %d or cache policy", calls)
	}
	body := w.Body.String()
	if strings.Contains(body, testVideoKey) || strings.Contains(body, "private-provider-error") {
		t.Fatal("leaked secret in client response")
	}
	var result cloudVideoResult
	if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Status == "" || ((result.Status == "failed") != (result.Error != "")) ||
		((result.Status == "succeeded") != (result.URL != "")) {
		t.Fatalf("invalid response %s", body)
	}
	return result
}

func TestCloudVideoCreate(t *testing.T) {
	for _, tc := range []struct{ model, wantModel string }{
		{"", "doubao-seedance-2-6-261215"}, {"ep-202512021003-abc12", "ep-202512021003-abc12"},
		{"doubao-seedance-2-0-fast-260128", "doubao-seedance-2-0-fast-260128"},
	} {
		request := strings.Replace(testVideoCreate, `"model":""`, `"model":"`+tc.model+`"`, 1)
		step := videoStep{"POST", "https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks",
			`{"model":"` + tc.wantModel + `","duration":6,"ratio":"16:9","resolution":"720p","content":[{"type":"text","text":"落日"}]}`,
			200, `{"id":"cgt-2026001-abc"}`}
		if got := simulateVideo(t, request, step); got.Status != "queued" || got.ID != "cgt-2026001-abc" {
			t.Fatalf("create seedance: %+v", got)
		}
	}
	for _, model := range []string{"MiniMax-Hailuo-2.3", "MiniMax-Hailuo-02"} {
		request := `{"provider":"minimax","action":"create","model":"` + model + `","key":"fake-key-012345","prompt":" 飞鸟 ","seconds":10,"confirmed":true}`
		step := videoStep{"POST", "https://api.minimax.cn/v1/video_generation",
			`{"model":"` + model + `","duration":10,"prompt":"飞鸟","resolution":"768P"}`,
			200, `{"task_id":"115334141465231360","base_resp":{"status_code":0}}`}
		if got := simulateVideo(t, request, step); got.Status != "queued" || got.ID != "115334141465231360" {
			t.Fatalf("create hailuo: %+v", got)
		}
	}
}

func TestCloudVideoQuery(t *testing.T) {
	const video = "https://cdn.example.cn/files/a.mp4?sig=a%2Bb&ts=111"
	for _, state := range []string{"queued", "running", "succeeded", "failed", "cancelled", "expired", "unexpected"} {
		step := videoStep{"GET", arkTasks + "/cgt-2026001-abc", "", 200, fmt.Sprintf(
			`{"id":"cgt-2026001-abc","status":%q,"content":{"video_url":%q},"error":{"message":"private-provider-error"}}`, state, video)}
		want := state
		if state == "cancelled" || state == "expired" || state == "unexpected" {
			want = "failed"
		}
		id := "cgt-2026001-abc"
		if state == "unexpected" {
			id = ""
		}
		if got := simulateVideo(t, testArkQuery, step); got.ID != id || got.Status != want || (want == "succeeded" && got.URL != video) {
			t.Fatalf("seedance %q: %+v", state, got)
		}
	}
	const endpoint = "https://api.minimax.cn/v1/query/video_generation?task_id=115334141465231360"
	for state, want := range map[string]string{"Preparing": "queued", "Queueing": "queued", "Processing": "running", "Fail": "failed", "unexpected": "failed"} {
		step := videoStep{"GET", endpoint, "", 200, fmt.Sprintf(
			`{"task_id":"115334141465231360","status":%q,"file_id":"","base_resp":{"status_code":0}}`, state)}
		id := "115334141465231360"
		if state == "unexpected" {
			id = ""
		}
		if got := simulateVideo(t, testMiniQuery, step); got.ID != id || got.Status != want {
			t.Fatalf("hailuo %q: %+v", state, got)
		}
	}
	steps := []videoStep{
		{"GET", endpoint, "", 200, miniResult},
		{"GET", "https://api.minimax.cn/v1/files/retrieve?file_id=905001002003004005", "", 200,
			`{"file":{"file_id":905001002003004005,"download_url":"` + video + `"},"base_resp":{"status_code":0}}`},
	}
	if got := simulateVideo(t, testMiniQuery, steps...); got.Status != "succeeded" || got.URL != video || got.ID != "115334141465231360" {
		t.Fatalf("hailuo file: %+v", got)
	}
	steps[1].body = strings.Replace(steps[1].body, "905001002003004005", "905001002003004006", 1)
	if got := simulateVideo(t, testMiniQuery, steps...); got.Status != "failed" {
		t.Fatal("accepted another file")
	}
}

func TestCloudVideoRejectBeforeSending(t *testing.T) {
	for _, sub := range [][2]string{
		{`,"confirmed":true`, ""}, {`true`, `false`}, {`true`, `"true"`}, {`true`, `false,"confirmed":true`},
		{`true`, `true,"endpoint":"https://other.example"`}, {`true`, `true,"id":"cgt-already"`},
		{`true`, `true,"Confirmed":true`}, {`"model":""`, `"model":"ep-../../"`}, {`"model":""`, `"model":"other"`},
		{`"model":""`, `"model":"doubao-seedance-"`}, {`"model":""`, `"model":"ep-` + strings.Repeat("1", 128) + `"`},
		{"seedance", "other"}, {"create", "download"}, {"落日", "  "}, {"落日", strings.Repeat("云", 2001)}, {"落日", testVideoKey},
		{testVideoKey, `bad\r\nnew-header`}, {testVideoKey, ""}, {`:6,`, `:7,`}, {"}", "}{}"}, {"}", "}" + strings.Repeat(" ", 33000)},
	} {
		if got := simulateVideo(t, strings.Replace(testVideoCreate, sub[0], sub[1], 1)); got.Status != "failed" {
			t.Fatal("accepted invalid create input")
		}
	}
	for _, bad := range []string{
		strings.Replace(testArkQuery, "cgt-2026001-abc", "cgt-../?next=xxx", 1),
		strings.Replace(testMiniQuery, "115334141465231360", "11&other=12", 1),
		strings.Replace(testMiniQuery, "115334141465231360", "", 1),
		strings.Replace(testMiniQuery, "}", `,"model":"MiniMax-Hailuo-2.3-Fast"}`, 1),
	} {
		if got := simulateVideo(t, bad); got.Status != "failed" {
			t.Fatal("accepted invalid query input")
		}
	}
}

func TestCloudVideoRejectUpstreamErrors(t *testing.T) {
	payload := `{"model":"doubao-seedance-2-6-261215","duration":6,"ratio":"16:9","resolution":"720p","content":[{"type":"text","text":"落日"}]}`
	for _, code := range []int{0, 301, 302, 307, 308, 400, 401, 403, 429, 500, 200} {
		step := videoStep{"POST", arkTasks, payload, code, `{"id":"cgt-fake-key-012345","error":"private-provider-error"}`}
		if got := simulateVideo(t, testVideoCreate, step); got.Status != "failed" || got.ID != "" || !strings.Contains(got.Error, "避免重复计费") {
			t.Fatal("unsafe create failure")
		}
	}
	for _, code := range []int{0, 307, 401, 429, 503} {
		step := videoStep{"GET", arkTasks + "/cgt-2026001-abc", "", code, "private-provider-error"}
		if got := simulateVideo(t, testArkQuery, step); got.Status != "failed" || got.ID != "" {
			t.Fatal("transient failure should not replace the saved task")
		}
	}
	for _, body := range []string{
		`{"id":"cgt-wrong","status":"queued"}`,
		`{"id":"cgt-2026001-abc","status":"running"}` + strings.Repeat(" ", 256<<10),
		`{"id":"cgt-2026001-abc","status":"running"}{}`,
	} {
		if got := simulateVideo(t, testArkQuery, videoStep{"GET", arkTasks + "/cgt-2026001-abc", "", 200, body}); got.Status != "failed" {
			t.Fatal("accepted invalid ark response")
		}
	}
	for _, body := range []string{
		strings.Replace(miniResult, "905001002003004005", "10&other=12", 1),
		strings.Replace(miniResult, "115334141465231360", "999", 1),
		strings.Replace(miniResult, `"status_code":0`, `"status_code":1004,"status_msg":"private-provider-error"`, 1),
		strings.Replace(miniResult, `"status_code":0`, "", 1),
	} {
		step := videoStep{"GET", miniMaxAPI + "/query/video_generation?task_id=115334141465231360", "", 200, body}
		if got := simulateVideo(t, testMiniQuery, step); got.Status != "failed" {
			t.Fatal("accepted invalid MiniMax response")
		}
	}
	for _, raw := range []string{"", "file:///local.mp4", "javascript:alert(1)", "http://cdn.example/a.mp4",
		"https://localhost/a.mp4", "https://127.0.0.1/a.mp4", "https://user:pass@cdn.example/a.mp4",
		"https://cdn.example/a.mp4?key=fake%2Dkey-012345", "https://cdn.example/a.mp4?key=" + testVideoKey} {
		step := videoStep{"GET", arkTasks + "/cgt-2026001-abc", "", 200, `{"id":"cgt-2026001-abc","status":"succeeded","content":{"video_url":"` + raw + `"}}`}
		if got := simulateVideo(t, testArkQuery, step); got.Status != "failed" {
			t.Fatalf("accepted unsafe result URL %q", raw)
		}
	}
}
