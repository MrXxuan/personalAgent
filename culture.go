package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var cultureZone = time.FixedZone("CST", 8*3600)

const (
	cultureCharts   = "https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/"
	cultureStore    = "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json="
	cultureNewGames = "https://store.steampowered.com/api/featuredcategories?l=schinese&cc=CN"
	cultureTagURL   = "https://store.steampowered.com/tagdata/populartags/schinese"
	cultureBili     = "https://api.bilibili.com/pgc/web/rank/list?day=3&season_type="
	cultureBangumi  = "https://api.bgm.tv/v0/subjects?type=2&year=%d&month=%d&sort=date&limit=100"
)

func cultureFetchJSON(address string, result any) error {
	data, err := publicData(address)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, result)
}
func cultureBatch(requests map[string]any) {
	var wg sync.WaitGroup
	for uri, ptr := range requests {
		wg.Add(1)
		go func() { defer wg.Done(); _ = cultureFetchJSON(uri, ptr) }()
	}
	wg.Wait()
}

func cultureCount(n int64) string {
	switch {
	case n >= 100000000:
		return fmt.Sprintf("%.2f 亿", float64(n)/100000000)
	case n >= 10000:
		return fmt.Sprintf("%.1f 万", float64(n)/10000)
	default:
		return strconv.FormatInt(n, 10)
	}
}

type cultureChart struct {
	Rank  int
	AppID int
	Peak  int64 `json:"peak_in_game"`
	Last  int   `json:"last_week_rank"`
}
type cultureGame struct {
	ID, Success, Type int
	Name              string
	TagIDs            []int
	Descriptors       []int `json:"content_descriptorids"`
	Assets            struct {
		Format string `json:"asset_url_format"`
		Header string
	}
	Release struct {
		Date int64 `json:"steam_release_date"`
	}
	Platforms struct {
		Windows, Mac bool
		Linux        bool `json:"steamos_linux"`
	}
	Basic struct{ Developers []struct{ Name string } } `json:"basic_info"`
}

func cultureDetails(ids []int) (map[int]cultureGame, error) {
	apps := make([]map[string]int, 0, len(ids))
	for _, id := range ids {
		apps = append(apps, map[string]int{"appid": id})
	}
	request, _ := json.Marshal(map[string]any{
		"ids": apps, "context": map[string]string{"language": "schinese", "country_code": "CN"},
		"data_request": map[string]any{"include_tag_count": 12, "include_tag_ids": true, "include_basic_info": true, "include_assets": true, "include_release": true, "include_platforms": true},
	})
	var data struct {
		Response struct {
			Items []cultureGame `json:"store_items"`
		}
	}
	if err := cultureFetchJSON(cultureStore+url.QueryEscape(string(request)), &data); err != nil {
		return nil, err
	}
	result := make(map[int]cultureGame)
	for _, item := range data.Response.Items {
		if item.ID > 0 && item.Success == 1 && item.Type == 0 && item.Name != "" {
			result[item.ID] = item
		}
	}
	return result, nil
}
func cultureSteamCard(item cultureGame, chart cultureChart, labels map[int]string, now time.Time) (Card, bool) {
	for _, id := range item.Descriptors {
		if id == 3 || id == 4 {
			return Card{}, false
		}
	}
	if item.Type != 0 || item.Name == "" || item.ID <= 0 {
		return Card{}, false
	}
	id := strconv.Itoa(item.ID)
	c := Card{ID: "steam-" + id, Title: item.Name, URL: "https://store.steampowered.com/app/" + id + "/?l=schinese", Source: "Steam", Date: item.Release.Date * 1000, Category: "新发售"}
	if item.Assets.Header != "" && strings.HasPrefix(item.Assets.Format, "steam/apps/"+id+"/") {
		c.Image = "https://shared.akamai.steamstatic.com/store_item_assets/" + strings.Replace(item.Assets.Format, "${FILENAME}", item.Assets.Header, 1)
	}
	prefer := map[int]bool{19: true, 21: true, 597: true, 599: true, 9: true, 122: true, 1664: true, 4106: true, 1667: true, 1774: true, 701: true, 1662: true, 1695: true, 1716: true, 3810: true, 1663: true, 10235: true, 1666: true, 32322: true, 3814: true, 1621: true, 87918: true, 176981: true, 620519: true, 1718: true, 1199779: true, 3968: true, 3942: true, 1773: true, 1684: true}
	// Pick genre tags first, then fill the remaining slots with play styles.
	for _, priority := range []bool{true, false} {
		for _, id := range item.TagIDs {
			if len(c.Tags) == 4 {
				break
			}
			if prefer[id] == priority && labels[id] != "" && id != 113 && id != 493 {
				c.Tags = append(c.Tags, labels[id])
			}
		}
	}
	if c.Tags == nil {
		c.Tags = []string{}
	}
	if item.Platforms.Windows {
		c.Tags = append(c.Tags, "Windows")
	}
	if item.Platforms.Mac {
		c.Tags = append(c.Tags, "macOS")
	}
	if item.Platforms.Linux {
		c.Tags = append(c.Tags, "Linux")
	}
	var lines []string
	if chart.Rank > 0 {
		c.Category = "热门游戏"
		c.Rank = chart.Rank
		c.Score = float64(chart.Peak)
		c.Metric = "峰值在线 " + cultureCount(chart.Peak)
		if chart.Last > 0 {
			diff := chart.Last - chart.Rank
			if diff != 0 {
				dir := "上升"
				if diff < 0 {
					dir = "下降"
					diff = -diff
				}
				lines = append(lines, fmt.Sprintf("较上周%s %d 名", dir, diff))
			} else {
				lines = append(lines, "与上周排名相同")
			}
		}
	} else {
		release := time.Unix(item.Release.Date, 0).In(cultureZone)
		if release.After(now) || release.Before(now.AddDate(0, 0, -45)) {
			return Card{}, false
		}
		c.Metric = release.Format("1 月 2 日发售")
	}
	if len(item.Basic.Developers) > 0 {
		lines = append(lines, "开发商 "+strings.TrimSpace(item.Basic.Developers[0].Name))
	}
	if len(c.Tags) > 0 {
		lines = append(lines, strings.Join(c.Tags, " / "))
	}
	c.Summary = strings.Join(lines, " · ")
	return c, true
}
func collectGames() (Board, error) {
	var popular struct {
		Response struct {
			Date  int64 `json:"rollup_date"`
			Ranks []cultureChart
		}
	}
	var fresh struct {
		New struct{ Items []struct{ ID, Type int } } `json:"new_releases"`
	}
	var vocabulary []struct {
		TagID int
		Name  string
	}
	cultureBatch(map[string]any{cultureCharts: &popular, cultureNewGames: &fresh, cultureTagURL: &vocabulary})
	labels := map[int]string{492: "独立", 19: "动作", 21: "冒险", 597: "休闲", 4182: "单人", 599: "模拟", 9: "策略", 122: "角色扮演", 3859: "多人", 1774: "射击", 1664: "解谜", 1662: "生存", 1663: "第一人称射击", 1718: "多人在线战术竞技", 1695: "开放世界", 3810: "沙盒", 1667: "恐怖", 1685: "合作", 1666: "卡牌游戏", 1716: "类 Rogue", 3968: "物理", 4191: "3D", 3871: "2D", 701: "体育"}
	for _, pair := range vocabulary {
		labels[pair.TagID] = strings.TrimSpace(pair.Name)
	}
	ranks := make(map[int]cultureChart)
	var ids []int
	for _, r := range popular.Response.Ranks {
		if r.Rank <= 0 || r.Rank > 25 || r.AppID <= 0 {
			continue
		}
		ranks[r.AppID] = r
		ids = append(ids, r.AppID)
	}
	for _, item := range fresh.New.Items {
		if item.ID > 0 && item.Type == 0 {
			ids = append(ids, item.ID)
		}
	}
	if len(ids) == 0 {
		return Board{}, errors.New("Steam 榜单和新发售暂不可用")
	}
	details, err := cultureDetails(ids)
	if err != nil {
		return Board{}, err
	}
	now := time.Now().In(cultureZone)
	b := Board{AsOf: now.UnixMilli()}
	seen := map[int]bool{}
	var top, newItems []Card
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		c, ok := cultureSteamCard(details[id], ranks[id], labels, now)
		if !ok {
			continue
		}
		if c.Rank > 0 {
			top = append(top, c)
		} else {
			newItems = append(newItems, c)
		}
	}
	sort.Slice(top, func(i, j int) bool { return top[i].Rank < top[j].Rank })
	sort.SliceStable(newItems, func(i, j int) bool { return newItems[i].Date > newItems[j].Date })
	b.Items = append(top, newItems...)
	if len(b.Items) == 0 {
		return Board{}, errors.New("Steam 暂未返回有效数据")
	}
	if len(top) > 0 {
		b.Note = "Steam 全球热门榜前 25 名中的国区可见游戏，保留原名次。峰值在线为榜期数据。"
		if popular.Response.Date > 0 {
			b.Note = "榜期 " + time.Unix(popular.Response.Date, 0).UTC().Format("2006-01-02") + " · " + b.Note
		}
	} else {
		b.Note = "热门榜暂未更新。"
	}
	if len(newItems) > 0 {
		b.Note += "国区新作按北京时间发售日排序。"
	} else {
		b.Note += "新发售暂未更新。"
	}
	return b, nil
}

type cultureBiliFeed struct {
	Code   int
	Result struct {
		List []struct {
			Rank                 int
			SeasonID             int `json:"season_id"`
			Title, Rating, Cover string
			Ep                   struct {
				State string `json:"index_show"`
			} `json:"new_ep"`
			Stat struct{ View, Follow int64 }
		}
	}
}

func cultureBiliCards(feed cultureBiliFeed, kind string) []Card {
	if feed.Code != 0 {
		return nil
	}
	var cards []Card
	for _, a := range feed.Result.List {
		if a.Rank < 1 || a.Rank > 15 || a.SeasonID <= 0 || a.Title == "" {
			continue
		}
		id := "ss" + strconv.Itoa(a.SeasonID)
		c := Card{ID: "bili-" + id, Category: kind, Title: a.Title, URL: "https://www.bilibili.com/bangumi/play/" + id, Source: "哔哩哔哩", Image: strings.Replace(a.Cover, "http://", "https://", 1), Rank: a.Rank, Metric: "累计播放 " + cultureCount(a.Stat.View), Score: float64(a.Stat.View)}
		c.Tags = []string{}
		var parts []string
		if a.Ep.State != "" {
			parts = append(parts, a.Ep.State)
			if strings.HasPrefix(a.Ep.State, "全") {
				c.Tags = []string{"已完结"}
			} else if strings.Contains(a.Ep.State, "更新") {
				c.Tags = []string{"更新中"}
			}
		}
		if a.Rating != "" {
			parts = append(parts, "站内评分 "+a.Rating)
		}
		if a.Stat.Follow > 0 {
			parts = append(parts, "追番 "+cultureCount(a.Stat.Follow))
		}
		c.Summary = strings.Join(parts, " · ")
		cards = append(cards, c)
	}
	return cards
}

type cultureSubject struct {
	ID, Type             int
	Date, Name, Platform string
	Title                string `json:"name_cn"`
	NSFW                 bool
	Images               struct{ Common string }
	Collection           struct{ Doing int64 }
	Tags                 []struct{ Name string }
}
type cultureBgmFeed struct{ Data []cultureSubject }

func cultureFreshAnime(data []cultureSubject, now time.Time) []Card {
	var cards []Card
	allowed := "|科幻|悬疑|奇幻|恋爱|喜剧|日常|青春|搞笑|战斗|热血|武侠|校园|动作|冒险|推理|音乐|运动|漫改|漫画改|小说改|轻小说改|游戏改|原创|历史|中国|日本|国产|治愈|百合|机战|偶像|3D|玄幻|仙侠|异世界|公路片|励志|美食|萌系|剧情|"
	for _, s := range data {
		if s.NSFW || s.ID <= 0 || s.Type != 2 || s.Title == "" || (s.Platform != "TV" && s.Platform != "WEB") {
			continue
		}
		t, err := time.ParseInLocation("2006-01-02", s.Date, cultureZone)
		if err != nil || t.After(now) || t.Before(now.AddDate(0, 0, -45)) {
			continue
		}
		id := strconv.Itoa(s.ID)
		c := Card{ID: "bgm-" + id, Title: s.Title, Category: "新番", URL: "https://bgm.tv/subject/" + id, Source: "Bangumi", Image: s.Images.Common, Date: t.UnixMilli(), Score: float64(s.Collection.Doing), Metric: "在看 " + cultureCount(s.Collection.Doing)}
		used := map[string]bool{}
		for _, tag := range s.Tags {
			k := tag.Name
			if k == "中国" {
				k = "国产"
			}
			if k == "漫改" {
				k = "漫画改"
			}
			if !used[k] && !strings.Contains(k, "|") && strings.Contains(allowed, "|"+k+"|") {
				c.Tags = append(c.Tags, k)
				used[k] = true
			}
			if len(c.Tags) >= 4 {
				break
			}
		}
		c.Tags = append(c.Tags, s.Platform)
		c.Summary = t.Format("1 月 2 日开播") + " · " + strings.Join(c.Tags, " / ")
		if s.Name != "" && s.Name != s.Title {
			c.Summary += " · " + s.Name
		}
		cards = append(cards, c)
	}
	sort.SliceStable(cards, func(i, j int) bool {
		if cards[i].Date == cards[j].Date {
			return cards[i].Score > cards[j].Score
		}
		return cards[i].Date > cards[j].Date
	})
	return cards[:min(len(cards), 18)]
}
func collectAnime() (Board, error) {
	now := time.Now().In(cultureZone)
	var imported, domestic cultureBiliFeed
	var first, previous cultureBgmFeed
	queries := map[string]any{cultureBili + "1": &imported, cultureBili + "4": &domestic, fmt.Sprintf(cultureBangumi, now.Year(), now.Month()): &first}
	if now.Day() <= 15 {
		prev := now.AddDate(0, 0, -now.Day())
		queries[fmt.Sprintf(cultureBangumi, prev.Year(), prev.Month())] = &previous
	}
	cultureBatch(queries)
	hot := cultureBiliCards(imported, "热门番剧")
	local := cultureBiliCards(domestic, "国创")
	recent := cultureFreshAnime(append(first.Data, previous.Data...), now)
	b := Board{AsOf: now.UnixMilli(), Note: "热门番剧、国创取哔哩哔哩三日榜前 15 名，播放量为累计值。新番取 Bangumi 已开播的中文名 TV 和网络动画，按首播日排序，人数为站内在看标记。"}
	if len(hot) == 0 {
		b.Note += " 番剧榜暂不可用。"
	}
	if len(local) == 0 {
		b.Note += " 国创榜暂不可用。"
	}
	if len(recent) == 0 {
		b.Note += " 暂无新番数据。"
	}
	b.Items = append(append(hot, recent...), local...)
	if len(b.Items) == 0 {
		return Board{}, errors.New("未能获取有效动漫数据")
	}
	return b, nil
}
