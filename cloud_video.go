package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	arkTasks        = "https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks"
	miniMaxAPI      = "https://api.minimax.cn/v1"
	seedanceDefault = "doubao-seedance-2-6-261215"
	hailuoDefault   = "MiniMax-Hailuo-2.3"
)

var (
	arkModelID       = regexp.MustCompile(`^(doubao-seedance|ep)(-[a-zA-Z0-9]+)+$`)
	arkTaskID        = regexp.MustCompile(`^cgt-[a-zA-Z0-9_-]{1,124}$`)
	miniMaxID        = regexp.MustCompile(`^[0-9]{1,64}$`)
	videoAPIKey      = regexp.MustCompile(`^[!-~]+$`)
	videoHost        = regexp.MustCompile(`^([a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$`)
	errVideoResponse = errors.New("视频平台未返回可用结果，请在平台控制台查看任务状态。")
)

type cloudVideoInput struct {
	Action, Provider, Model, Key, Prompt, ID string
	Seconds                                  int
	Confirmed                                bool
}

type cloudVideoResult struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	URL    string `json:"url,omitempty"`
	Error  string `json:"error,omitempty"`
}

// 计费确认只接受一次明确的 confirmed:true，拒绝重复字段、未知字段和多段 JSON。
func (in *cloudVideoInput) read(body io.Reader) error {
	invalid := errors.New("视频请求格式错误或内容过长。")
	fields := map[string]any{
		"action": &in.Action, "provider": &in.Provider, "model": &in.Model, "key": &in.Key,
		"prompt": &in.Prompt, "id": &in.ID, "seconds": &in.Seconds, "confirmed": &in.Confirmed,
	}
	d := json.NewDecoder(body)
	if tok, err := d.Token(); err != nil || tok != json.Delim('{') {
		return invalid
	}
	for d.More() {
		tok, err := d.Token()
		name, ok := tok.(string)
		if err != nil || !ok || fields[name] == nil || d.Decode(fields[name]) != nil {
			return invalid
		}
		delete(fields, name)
	}
	if tok, err := d.Token(); err != nil || tok != json.Delim('}') || d.Decode(new(any)) != io.EOF {
		return invalid
	}
	if len(in.Key) < 8 || len(in.Key) > 4096 || !videoAPIKey.MatchString(in.Key) {
		return errors.New("请填写有效的视频平台 API Key。")
	}
	switch in.Provider {
	case "seedance":
		if in.Model == "" {
			in.Model = seedanceDefault
		}
		if len(in.Model) > 128 || !arkModelID.MatchString(in.Model) {
			return errors.New("请填写 doubao-seedance- 开头的模型 ID 或 ep- 开头的方舟接入点 ID。")
		}
	case "minimax":
		if in.Model == "" {
			in.Model = hailuoDefault
		}
		if in.Model != hailuoDefault && in.Model != "MiniMax-Hailuo-02" {
			return errors.New("请选择支持文生视频的海螺模型。")
		}
	default:
		return errors.New("请选择火山方舟 Seedance 或 MiniMax 海螺。")
	}
	switch in.Action {
	case "create":
		if !in.Confirmed {
			return errors.New("请先确认向视频平台提交可能产生费用的生成任务。")
		}
		in.Prompt = strings.TrimSpace(in.Prompt)
		if in.ID != "" || (in.Seconds != 6 && in.Seconds != 10) {
			return errors.New("请新建 6 秒或 10 秒的视频任务。")
		}
		if in.Prompt == "" || utf8.RuneCountInString(in.Prompt) > 2000 || strings.ContainsRune(in.Prompt, 0) {
			return errors.New("请填写 1 至 2000 字的视频描述。")
		}
		if strings.Contains(in.Prompt, in.Key) || strings.Contains(in.Model, in.Key) {
			return errors.New("请勿将 API Key 填入视频描述或模型 ID。")
		}
	case "query":
		if !in.validID(in.ID) {
			return errors.New("视频任务 ID 无效，请检查平台和任务 ID。")
		}
	default:
		return invalid
	}
	return nil
}

func (in cloudVideoInput) validID(id string) bool {
	if strings.Contains(id, in.Key) {
		return false
	}
	if in.Provider == "seedance" {
		return arkTaskID.MatchString(id)
	}
	return miniMaxID.MatchString(id)
}

func writeCloudVideo(w http.ResponseWriter, r *http.Request) {
	serveCloudVideo(w, r, http.DefaultTransport)
}

func serveCloudVideo(w http.ResponseWriter, r *http.Request, transport http.RoundTripper) {
	w.Header().Set("Cache-Control", "no-store")
	var in cloudVideoInput
	// 查询中断时不改变本地任务状态，只有服务商明确宣告失败才带回 ID。
	fail := func(message string) {
		jsonReply(w, cloudVideoResult{Status: "failed", Error: message})
	}
	if r.Method != http.MethodPost || r.URL.RawQuery != "" {
		fail("请通过应用提交视频请求。")
		return
	}
	if err := in.read(http.MaxBytesReader(w, r.Body, 32<<10)); err != nil {
		fail(err.Error())
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	client := &http.Client{
		Transport:     transport,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	var out cloudVideoResult
	var err error
	if in.Provider == "seedance" {
		out, err = in.seedance(ctx, client)
	} else {
		out, err = in.hailuo(ctx, client)
	}
	if err != nil {
		msg := err.Error()
		if in.Action == "create" {
			msg += " 再次提交前请检查平台任务列表，避免重复计费。"
		}
		fail(msg)
		return
	}
	if out.Status == "succeeded" && !validVideoURL(out.URL, in.Key) {
		fail("未取得有效的 HTTPS 视频链接，请到平台控制台查看。")
		return
	}
	jsonReply(w, out)
}

// 只向下方固定的官方接口传递密钥。平台返回的成片链接交给用户，服务端不访问这个链接。
func (in cloudVideoInput) request(ctx context.Context, client *http.Client, endpoint string, data any, result any) error {
	method := http.MethodGet
	var body io.Reader
	if data != nil {
		b, err := json.Marshal(data)
		if err != nil {
			return errVideoResponse
		}
		body = bytes.NewReader(b)
		method = http.MethodPost
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return errVideoResponse
	}
	if body != nil {
		req.GetBody = nil // 不重放计费请求。
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Authorization", "Bearer "+in.Key)
	resp, err := client.Do(req)
	if err != nil {
		return errors.New("视频平台连接中断或超时，请检查网络并在平台核对任务状态。")
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusUnauthorized, http.StatusForbidden:
		return errors.New("视频平台拒绝访问，请检查 API Key 和模型授权。")
	case http.StatusTooManyRequests:
		return errors.New("视频平台请求过于频繁，请稍后再试。")
	case http.StatusBadRequest:
		return errors.New("视频平台拒绝了参数，请检查模型、时长、描述或任务 ID。")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return errVideoResponse
	}
	const limit = 256 << 10
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || len(b) > limit || json.Unmarshal(b, result) != nil {
		return errVideoResponse
	}
	return nil
}

func validVideoURL(raw, key string) bool {
	if raw == "" || len(raw) > 16384 || strings.ContainsAny(raw, "\\#\r\n\t ") {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || !videoHost.MatchString(strings.ToLower(u.Host)) {
		return false
	}
	decoded, err := url.PathUnescape(raw)
	return err == nil && !strings.Contains(raw, key) && !strings.Contains(decoded, key) && !strings.ContainsAny(decoded, "\r\n\x00")
}

func (in cloudVideoInput) seedance(ctx context.Context, client *http.Client) (cloudVideoResult, error) {
	var response struct {
		ID, Status string
		Content    struct {
			VideoURL string `json:"video_url"`
		}
	}
	endpoint := arkTasks
	var data any
	if in.Action == "create" {
		data = map[string]any{
			"model": in.Model, "duration": in.Seconds, "resolution": "720p", "ratio": "16:9",
			"content": []map[string]string{{"type": "text", "text": in.Prompt}},
		}
	} else {
		endpoint += "/" + in.ID
	}
	if err := in.request(ctx, client, endpoint, data, &response); err != nil {
		return cloudVideoResult{}, err
	}
	if !in.validID(response.ID) || (in.ID != "" && response.ID != in.ID) {
		return cloudVideoResult{}, errVideoResponse
	}
	out := cloudVideoResult{ID: response.ID, Status: "queued"}
	if in.Action == "create" {
		return out, nil
	}
	switch response.Status {
	case "queued", "running":
		out.Status = response.Status
	case "succeeded":
		out.Status, out.URL = "succeeded", response.Content.VideoURL
	case "cancelled", "expired":
		out.Status, out.Error = "failed", "方舟视频任务已取消或过期。"
	case "failed":
		out.Status, out.Error = "failed", "方舟未能生成视频，请在控制台查看失败原因。"
	default:
		return out, errVideoResponse
	}
	return out, nil
}

type hailuoResponse struct {
	Base struct {
		Code *int `json:"status_code"`
	} `json:"base_resp"`
	TaskID json.Number `json:"task_id"`
	Status string
	FileID json.RawMessage `json:"file_id"`
	File   struct {
		ID  json.Number `json:"file_id"`
		URL string      `json:"download_url"`
	}
}

func (in cloudVideoInput) hailuo(ctx context.Context, client *http.Client) (cloudVideoResult, error) {
	call := func(path string, data any) (hailuoResponse, error) {
		var resp hailuoResponse
		if err := in.request(ctx, client, miniMaxAPI+path, data, &resp); err != nil {
			return resp, err
		}
		if resp.Base.Code == nil || *resp.Base.Code != 0 {
			return resp, errors.New("海螺接口请求失败，请检查密钥、账户余额和任务状态。")
		}
		return resp, nil
	}
	if in.Action == "create" {
		task, err := call("/video_generation", map[string]any{
			"model": in.Model, "prompt": in.Prompt, "duration": in.Seconds, "resolution": "768P",
		})
		if err != nil {
			return cloudVideoResult{}, err
		}
		if !in.validID(task.TaskID.String()) {
			return cloudVideoResult{}, errVideoResponse
		}
		return cloudVideoResult{ID: task.TaskID.String(), Status: "queued"}, nil
	}

	task, err := call("/query/video_generation?task_id="+in.ID, nil)
	if err != nil {
		return cloudVideoResult{}, err
	}
	if task.TaskID.String() != in.ID {
		return cloudVideoResult{}, errVideoResponse
	}
	out := cloudVideoResult{ID: in.ID}
	switch task.Status {
	case "Preparing", "Queueing":
		out.Status = "queued"
	case "Processing":
		out.Status = "running"
	case "Fail":
		out.Status, out.Error = "failed", "海螺未能生成视频，请在平台查看失败原因。"
	case "Success":
		// 排队时 file_id 可能为空。成功后按十进制读取，避免浮点数丢失精度。
		var fileID json.Number
		if json.Unmarshal(task.FileID, &fileID) != nil || !in.validID(fileID.String()) {
			return out, errVideoResponse
		}
		id := fileID.String()
		file, err := call("/files/retrieve?file_id="+id, nil)
		if err != nil {
			return out, err
		}
		if file.File.ID.String() != id {
			return out, errVideoResponse
		}
		out.Status, out.URL = "succeeded", file.File.URL
	default:
		return out, errVideoResponse
	}
	return out, nil
}
