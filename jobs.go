package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const jobAPI = "https://careers.tencent.com/tencentcareer/api/post/"

var jobTimezone = time.FixedZone("CST", 8*3600)

type jobSkill struct {
	name string
	re   *regexp.Regexp
}

func skill(name, pattern string) jobSkill {
	return jobSkill{name, regexp.MustCompile("(?i)" + pattern)}
}

var jobSkills = []jobSkill{
	skill("Python", `\bpython[23]?\b`), skill("Java", `\bjava\b`), skill("Go", `\bgo(lang)?\b`),
	skill("C++", `c\+\+`), skill("PHP", `\bphp\b`), skill("JavaScript", `\b(javaScript|js)\b`),
	skill("Linux", `linux`), skill("数据库", `数据库|database`), skill("云计算", `云计算|公有云|私有云|云原生`),
	skill("算法与数据结构", `数据结构|算法基础|算法设计`), skill("SQL", `\bsql\b|mysql|postgresql`),
	skill("Excel", `\bexcel\b|数据透视表|vlookup`), skill("PPT", `\bppt\b|powerpoint`),
	skill("数据分析", `数据分析|数据挖掘|分析数据|data analysis`), skill("统计分析", `统计分析|统计建模|假设检验`),
	skill("数据可视化", `可视化|tableau|power\s*bi`), skill("用户研究", `用户研究|用户访谈|用户调研|用研`),
	skill("需求分析", `需求分析|需求挖掘|挖掘需求|理解用户需求`), skill("产品设计", `产品设计|产品原型|产品规划`),
	skill("交互设计", `交互设计|人机交互`), skill("Figma", `figma`), skill("Axure", `axure`),
	skill("Photoshop", `photoshop`), skill("Illustrator", `illustrator`), skill("作品集", `作品集|portfolio`),
	skill("活动策划", `活动策划|策划活动`), skill("用户增长", `用户增长|拉新|用户留存`),
	skill("内容运营", `内容运营|内容策划|新媒体运营`), skill("市场调研", `市场调研|市场研究|竞品分析`),
	skill("品牌营销", `品牌营销|品牌推广|品牌传播`), skill("商务谈判", `商务谈判|商业谈判`),
	skill("客户管理", `客户关系|客户管理|\bcrm\b`), skill("财务分析", `财务分析|财务建模|预算管理`),
	skill("招聘", `招聘经验|招聘渠道|招聘流程`), skill("项目管理", `项目管理|\bpmp\b`),
	skill("报告写作", `报告撰写|撰写报告|文档写作|文案功底`), skill("英语", `英语|英文|\benglish\b`),
	skill("沟通协作", `沟通|团队合作|跨部门协作|团队协作`),
}

func jobTags(req string) []string {
	out := []string{}
	for _, d := range jobSkills {
		if d.re.MatchString(req) {
			out = append(out, d.name)
		}
	}
	return out
}

type jobPost struct {
	PostId, RecruitPostName, CountryName, LocationName, CategoryName, Responsibility, Requirement, LastUpdateTime, RequireWorkYearsName string
	IsValid                                                                                                                             bool
}

var jobDataRole = regexp.MustCompile(`(?i)数据(分析|科学|仓库|开发|治理|工程师|挖掘)|数仓|经营分析|商业分析|data (analyst|scientist|engineer)`)
var jobGraduate = regexp.MustCompile(`校招|校园招聘|应届|20\d{2}\s*届`)

func jobClass(p jobPost) string {
	title := strings.TrimSpace(p.RecruitPostName)
	if !p.IsValid || title == "" || strings.TrimSpace(p.LocationName) == "" {
		return ""
	}
	if jobDataRole.MatchString(title) {
		return "数据"
	}
	switch p.CategoryName {
	case "技术", "研发":
		return "研发"
	case "设计":
		return "设计"
	case "营销与公关", "市场", "销售":
		return "市场"
	case "人力资源", "财务", "行政支持", "法律", "法务", "采购", "审计", "职能":
		return "职能"
	}
	switch {
	case strings.Contains(title, "设计师"):
		return "设计"
	case strings.Contains(strings.ReplaceAll(title, "运营商", ""), "运营"):
		return "运营"
	case strings.Contains(title, "销售") || strings.Contains(title, "营销"):
		return "市场"
	case p.CategoryName == "产品":
		return "产品"
	default:
		return "其他"
	}
}

func jobStage(p jobPost) string {
	s := p.RecruitPostName + " " + p.RequireWorkYearsName
	if strings.Contains(s, "实习") {
		return "实习"
	}
	if jobGraduate.MatchString(s) {
		return "校招"
	}
	return "社招"
}

func jobFetch(ctx context.Context, address string, dest any) error {
	req, e := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if e != nil {
		return e
	}
	req.Header.Set("User-Agent", "PersonalBrief/0.2 RSS Reader")
	r, e := publicClient.Do(req)
	if e != nil {
		return e
	}
	defer r.Body.Close()
	if r.StatusCode != http.StatusOK {
		return fmt.Errorf("招聘官网 HTTP %d", r.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(dest)
}
func jobTime(raw string) int64 {
	t, e := time.ParseInLocation("2006-01-02", raw, jobTimezone)
	if e != nil {
		return 0
	}
	return t.UnixMilli()
}
func jobDate(raw string) int64 {
	return jobTime(strings.NewReplacer("年", "-", "月", "-", "日", "").Replace(raw))
}
func jobText(text string) string {
	r := []rune(strings.Join(strings.Fields(text), " "))
	if len(r) > 157 {
		return string(r[:157]) + "…"
	}
	return string(r)
}

func shortlistJobs(posts []jobPost, now time.Time) []jobPost {
	sort.SliceStable(posts, func(i, j int) bool { return jobDate(posts[i].LastUpdateTime) > jobDate(posts[j].LastUpdateTime) })
	since := jobTime(now.In(jobTimezone).AddDate(0, 0, -90).Format("2006-01-02"))
	var shortlist []jobPost
	count := map[string]int{}
	seen := map[string]bool{}
	for _, p := range posts {
		category, day := jobClass(p), jobDate(p.LastUpdateTime)
		if category == "" || p.PostId == "" || seen[p.PostId] || count[category] >= 4 || day < since || day > now.UnixMilli() {
			continue
		}
		seen[p.PostId] = true
		count[category]++
		shortlist = append(shortlist, p)
	}
	return shortlist
}

func collectJobs() (Board, error) {
	now := time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), 18*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	type listing struct {
		Code int
		Data struct{ Posts []jobPost }
	}
	queries := []string{"", "研发", "产品", "设计", "运营", "市场", "财务", "数据分析", "校招", "实习"}
	slots := make(chan struct{}, 4)
	pages := make([]listing, len(queries))
	for i, query := range queries {
		wg.Add(1)
		go func(i int, q string) {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			addr := jobAPI + "Query?keyword=" + url.QueryEscape(q) + "&pageIndex=1&pageSize=40&language=zh-cn"
			if jobFetch(ctx, addr, &pages[i]) != nil {
				pages[i].Code = 0
			}
		}(i, query)
	}
	wg.Wait()
	var posts []jobPost
	good := 0
	for _, page := range pages {
		if page.Code == 200 {
			good++
			posts = append(posts, page.Data.Posts...)
		}
	}
	shortlist := shortlistJobs(posts, now)
	// A list result has duties only. Do not use duties as a substitute for the employer's qualifications.
	results := make([]Card, len(shortlist))
	requirements := make([]string, len(shortlist))

	for n, p := range shortlist {
		wg.Add(1)
		go func(n int, p jobPost) {
			defer wg.Done()
			select {
			case slots <- struct{}{}:
			case <-ctx.Done():
				return
			}
			defer func() { <-slots }()
			var detail struct {
				Code int
				Data jobPost
			}
			if jobFetch(ctx, jobAPI+"ByPostId?postId="+url.QueryEscape(p.PostId)+"&language=zh-cn", &detail) != nil {
				return
			}
			q := detail.Data
			if detail.Code != 200 || q.PostId != p.PostId || strings.TrimSpace(q.RecruitPostName) == "" || strings.TrimSpace(q.LocationName) == "" || strings.TrimSpace(q.Requirement) == "" {
				return
			}
			requirements[n] = strings.Join(strings.Fields(q.Requirement), "")
			results[n] = Card{ID: "tencent-" + q.PostId, Title: strings.TrimSpace(q.RecruitPostName), Source: "腾讯招聘", Category: jobClass(p), City: q.LocationName, Stage: jobStage(q), Metric: q.RequireWorkYearsName, Date: jobDate(p.LastUpdateTime), Tags: jobTags(q.Requirement), Summary: jobText(q.Requirement), URL: "https://careers.tencent.com/jobdesc.html?postId=" + url.QueryEscape(q.PostId)}
		}(n, p)
	}
	wg.Wait()
	var board Board
	board.AsOf = now.UnixMilli()
	seen := map[string]bool{}
	complete := 0
	for i, c := range results {
		if c.ID != "" {
			complete++
			if !seen[requirements[i]] {
				board.Items = append(board.Items, c)
				seen[requirements[i]] = true
			}
		}
	}
	if len(board.Items) == 0 {
		return Board{}, fmt.Errorf("招聘官网暂无可核验的岗位要求")
	}
	live := len(board.Items)
	board.Items = append(board.Items, archivedCampusJobs(now)...)
	sort.SliceStable(board.Items, func(i, j int) bool { return board.Items[i].Date > board.Items[j].Date })
	board.Note = fmt.Sprintf("腾讯官网近 90 天职位抽样 %d 条，每类最多 4 条，按职位 ID 与任职要求去重。", live)
	if archived := len(board.Items) - live; archived > 0 {
		board.Note += fmt.Sprintf("另有百度官网历史样本 %d 条。", archived)
	}
	board.Note += "方向按职位名称和类别归纳。技能按要求提及计，含备选及加分项。仅代表样本，是否仍在招聘请查原页。"
	if good < len(queries) || complete < len(shortlist) {
		board.Note += fmt.Sprintf(" 此次成功读取 %d/%d 组检索和 %d/%d 条详情。", good, len(queries), complete, len(shortlist))
	}
	return board, nil
}

// 官网校招与实习样本只保留一年，沿用原发布日期，不混入实时职位。
func archivedCampusJobs(now time.Time) []Card {
	data, err := initial.ReadFile("snapshots/jobs.json")
	var snapshot Board
	if err != nil || json.Unmarshal(data, &snapshot) != nil {
		return nil
	}
	var out []Card
	for _, item := range snapshot.Items {
		if item.Metric == "历史样本" && item.Date <= now.UnixMilli() && item.Date >= now.AddDate(-1, 0, 0).UnixMilli() {
			out = append(out, item)
		}
	}
	return out
}
