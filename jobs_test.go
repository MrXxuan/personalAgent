package main

import (
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestJobSkills(t *testing.T) {
	tags := jobTags("C/C++，C++、Python，Golang，Figma，PPT、数据透视表、SQL、用户调研、财务分析、沟通协作")
	for _, k := range []string{"C++", "Go", "Python", "Figma", "PPT", "Excel", "SQL", "用户研究", "财务分析", "沟通协作"} {
		if !slices.Contains(tags, k) {
			t.Fatal(k, tags)
		}
	}
	if strings.Count(strings.Join(tags, " "), "C++") != 1 || slices.Contains(jobTags("JavaScript"), "Java") {
		t.Fatal("overlapping skills")
	}
}

func TestJobCategories(t *testing.T) {
	for _, tc := range []struct{ title, source, category, stage string }{
		{"后端开发工程师", "技术", "研发", "社招"}, {"产品经理（校招）", "产品", "产品", "校招"},
		{"视觉设计师", "设计", "设计", "社招"}, {"用户运营实习生", "产品", "运营", "实习"},
		{"2027 届品牌经理", "营销与公关", "市场", "校招"}, {"预算管理", "财务", "职能", "社招"},
		{"数据分析师", "产品", "数据", "社招"}, {"客户服务", "销售、服务与支持", "其他", "社招"},
	} {
		p := jobPost{IsValid: true, LocationName: "上海", RecruitPostName: tc.title, CategoryName: tc.source}
		if jobClass(p) != tc.category || jobStage(p) != tc.stage {
			t.Fatal(tc)
		}
		p.IsValid = false
		if jobClass(p) != "" {
			t.Fatal("inactive job")
		}
	}
}

func TestJobShortlist(t *testing.T) {
	now := time.UnixMilli(jobTime("2026-12-30"))
	var posts []jobPost
	for i, id := range []string{"1", "1", "2", "3", "4", "5", "6", "7", "8", "9"} {
		p := jobPost{IsValid: true, PostId: id, LocationName: "上海", RecruitPostName: "服务端工程师", CategoryName: "技术", LastUpdateTime: "2026年12月29日"}
		switch i {
		case 6:
			p.LastUpdateTime = "2026年12月30日"
		case 7:
			p.CategoryName = "产品"
		case 8:
			p.CategoryName = "财务"
			p.LastUpdateTime = "2027年01月01日"
		case 9:
			p.CategoryName = "设计"
			p.LastUpdateTime = "2026年01月01日"
		}
		posts = append(posts, p)
	}
	list := shortlistJobs(posts, now)
	if len(list) != 5 || list[0].PostId != "6" || list[4].PostId != "7" {
		t.Fatal(list)
	}
	seen := map[string]bool{}
	for _, p := range list {
		if seen[p.PostId] {
			t.Fatal("duplicate ID")
		}
		seen[p.PostId] = true
	}
}

func TestJobSnapshot(t *testing.T) {
	var b Board
	buf, err := initial.ReadFile("snapshots/jobs.json")
	if err != nil || json.Unmarshal(buf, &b) != nil {
		t.Fatal("invalid jobs snapshot")
	}
	categories, stages := map[string]bool{}, map[string]bool{}
	for _, c := range b.Items {
		if c.Date <= 0 || c.Date > b.AsOf || c.City == "" || c.Summary == "" || !strings.HasPrefix(c.URL, "https://") {
			t.Fatal(c)
		}
		categories[c.Category], stages[c.Stage] = true, true
	}
	if len(categories) < 7 || len(stages) != 3 {
		t.Fatal("missing categories or stages", categories, stages)
	}
	now := time.UnixMilli(b.AsOf)
	if len(archivedCampusJobs(now)) == 0 || len(archivedCampusJobs(now.AddDate(1, 0, 1))) != 0 {
		t.Fatal("archive expiry")
	}
}

func TestJobLive(t *testing.T) {
	if os.Getenv("JOBS_LIVE") != "1" {
		t.Skip("offline")
	}
	b, e := collectJobs()
	if e != nil {
		t.Fatal(e)
	}
	used := map[string]bool{}
	for _, c := range b.Items {
		if used[c.ID] || c.Date <= 0 || c.Category == "" || c.Stage == "" || c.City == "" {
			t.Fatal(c)
		}
		used[c.ID] = true
	}
	t.Log(len(b.Items), b.Note)
}
