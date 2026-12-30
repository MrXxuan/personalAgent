package main

import (
	"context"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// A watch is opt-in, private to this device and configured outside the app.
// Without Match, only records imported locally are checked. Web requests cannot
// set the source, change matching rules or import a result.
type watchConfig struct {
	Directory, Title, Source     string
	AllowedHosts, Aliases, Match []string
	Exclude, Since               string
	include                      []*regexp.Regexp
	exclude                      *regexp.Regexp
}

type watchPerson struct{ Name, Institution, Project string }
type watchNotice struct {
	Title, URL, Published string
	Summary               string `json:",omitempty"`
	People                []watchPerson
}
type watchIndex struct {
	Checked, Warning string
	Result           *watchNotice
}
type watchStatus struct {
	Configured, Enabled, Remote bool
	Title, Source               string
	Aliases                     []string
	watchIndex
}

var (
	watchMutex     sync.Mutex
	watchDirectory = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,96}$`)
	watchHost      = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)
	watchAnchor    = regexp.MustCompile(`(?is)<a\b[^>]*?\shref\s*=\s*["']([^"']+)["'][^>]*>(.*?)</a\s*>`)
	watchTags      = regexp.MustCompile(`(?s)<[^>]*>`)
	watchDate      = regexp.MustCompile(`\b[0-9]{4}-[0-9]{2}-[0-9]{2}\b`)
	errWatchConfig = errors.New("请检查本机关注配置。")
	errWatchNotice = errors.New("请检查记录的标题、来源、日期和内容。")
)

func watchRoot() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "个人助理", "watch"), nil
}
func watchConfigured() bool {
	root, err := watchRoot()
	if err != nil {
		return false
	}
	_, err = os.Stat(filepath.Join(root, "config.json"))
	return err == nil
}

func watchHostOK(host string) bool {
	if len(host) > 253 || !watchHost.MatchString(host) {
		return false
	}
	for _, suffix := range []string{".localhost", ".local", ".internal", ".home", ".arpa", ".lan", ".onion"} {
		if strings.HasSuffix(host, suffix) {
			return false
		}
	}
	return true
}
func watchURL(raw string) *url.URL {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 2048 || u.Scheme != "https" || u.User != nil || u.Fragment != "" || u.Opaque != "" || !watchHostOK(strings.ToLower(u.Host)) || strings.ContainsAny(u.Path, "\\\r\n") || strings.Contains(u.Path, "..") {
		return nil
	}
	return u
}
func (c *watchConfig) prepare() error {
	if !watchDirectory.MatchString(c.Directory) || !filepath.IsLocal(c.Directory) || strings.TrimSpace(c.Title) == "" || len(c.Title) > 240 || len(c.Aliases) > 32 || len(c.AllowedHosts) > 16 || len(c.Match) > 16 {
		return errWatchConfig
	}
	source := watchURL(c.Source)
	if source == nil || source.RawQuery != "" {
		return errWatchConfig
	}
	c.AllowedHosts = append(c.AllowedHosts, source.Host)
	for _, host := range c.AllowedHosts {
		if !watchHostOK(strings.ToLower(host)) {
			return errWatchConfig
		}
	}
	for _, alias := range c.Aliases {
		if strings.TrimSpace(alias) == "" || len(alias) > 240 {
			return errWatchConfig
		}
	}
	if c.Since != "" {
		if _, err := time.Parse(time.DateOnly, c.Since); err != nil {
			return errWatchConfig
		}
	}
	for _, pattern := range c.Match {
		if len(pattern) > 512 {
			return errWatchConfig
		}
		re, err := regexp.Compile("(?i)" + pattern)
		if err != nil || re.MatchString("") {
			return errWatchConfig
		}
		c.include = append(c.include, re)
	}
	if c.Exclude != "" {
		if len(c.Exclude) > 512 {
			return errWatchConfig
		}
		re, err := regexp.Compile("(?i)" + c.Exclude)
		if err != nil {
			return errWatchConfig
		}
		c.exclude = re
	}
	return nil
}
func (c watchConfig) valid(n watchNotice) bool {
	u := watchURL(n.URL)
	if u == nil {
		return false
	}
	allowed := false
	for _, host := range c.AllowedHosts {
		if strings.EqualFold(host, u.Host) {
			allowed = true
			break
		}
	}
	if !allowed || n.Published < c.Since || n.Published > time.Now().Format(time.DateOnly) {
		return false
	}
	if _, err := time.Parse(time.DateOnly, n.Published); err != nil {
		return false
	}
	title := strings.Join(strings.Fields(n.Title), "")
	if title == "" || len(n.Title) > 900 || len(n.Summary) > 4000 || len(n.People) > 200 || c.exclude != nil && c.exclude.MatchString(title) {
		return false
	}
	for _, re := range c.include {
		if !re.MatchString(title) {
			return false
		}
	}
	for _, p := range n.People {
		if strings.TrimSpace(p.Name) == "" || len(p.Name) > 160 || len(p.Institution) > 320 || len(p.Project) > 800 {
			return false
		}
	}
	return true
}

// A dated link is only a lead. Additional details come from local verification.
func (c watchConfig) find(raw string) (*watchNotice, error) {
	base := watchURL(c.Source)
	if base == nil || len(c.include) == 0 {
		return nil, errWatchConfig
	}
	var latest *watchNotice
	found := false
	for _, a := range watchAnchor.FindAllStringSubmatch(raw, 4096) {
		u, err := base.Parse(html.UnescapeString(a[1]))
		if err != nil {
			continue
		}
		date := watchDate.FindString(u.Path)
		if date == "" {
			continue
		}
		found = true
		title := strings.TrimSpace(html.UnescapeString(watchTags.ReplaceAllString(a[2], "")))
		item := watchNotice{Title: title, URL: u.String(), Published: date}
		if c.valid(item) && (latest == nil || item.Published > latest.Published) {
			latest = &item
		}
	}
	if !found {
		return nil, errors.New("来源未提供带日期的链接。")
	}
	return latest, nil
}

// Exclude special IPv4 ranges outside the private and link-local ranges.
var watchReserved = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
}

func watchPublic(ip netip.Addr) bool {
	if !ip.Is4() || !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, reserved := range watchReserved {
		if reserved.Contains(ip) {
			return false
		}
	}
	return true
}

// Only the configured index can be requested. Resolve once inside the dialer
// and connect directly to a checked IP, keeping the original hostname for TLS.
func watchDial(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil || port != "443" || !watchHostOK(strings.ToLower(host)) {
		return nil, errWatchConfig
	}
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip4", host)
	if err != nil {
		return nil, err
	}
	for _, ip := range ips {
		if watchPublic(ip) {
			return (&net.Dialer{}).DialContext(ctx, "tcp4", net.JoinHostPort(ip.String(), port))
		}
	}
	return nil, errWatchConfig
}
func (c watchConfig) fetch(ctx context.Context) (*watchNotice, error) {
	if watchURL(c.Source) == nil || len(c.include) == 0 {
		return nil, errWatchConfig
	}
	req, err := http.NewRequestWithContext(ctx, "GET", c.Source, nil)
	if err != nil {
		return nil, err
	}
	client := http.Client{
		Timeout:       12 * time.Second,
		Transport:     &http.Transport{DialContext: watchDial, DisableKeepAlives: true, MaxResponseHeaderBytes: 1 << 16},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	const size = 2 << 20
	data, err := io.ReadAll(io.LimitReader(res.Body, size+1))
	if err != nil || res.StatusCode != http.StatusOK || len(data) > size {
		return nil, errors.New("无法读取配置的来源。")
	}
	return c.find(string(data))
}

func writeWatch(dir, key string, item any) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".saving-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(item)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), filepath.Join(dir, key))
}
func readWatch(dir, key string, item any) error {
	path := filepath.Join(dir, key)
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() > 2<<20 {
		return errWatchConfig
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, item)
}

// Read legacy local snapshots without changing them. A paused subscription
// keeps its verified record and is never resumed by a background check.
func runWatch(ctx context.Context, root, op string, source io.Reader) (watchStatus, error) {
	watchMutex.Lock()
	defer watchMutex.Unlock()
	var s watchStatus
	var cfg *watchConfig
	if err := readWatch(root, "config.json", &cfg); err != nil {
		return s, errWatchConfig
	}
	if cfg == nil {
		if op == "status" || op == "check" {
			return s, nil
		}
		return s, errWatchConfig
	}
	if err := cfg.prepare(); err != nil {
		return s, err
	}
	dir := filepath.Join(root, cfg.Directory)
	if info, err := os.Lstat(dir); err == nil && !info.IsDir() || err != nil && !os.IsNotExist(err) {
		return s, errWatchConfig
	}
	s.Configured, s.Remote = true, len(cfg.include) > 0
	s.Title, s.Source, s.Aliases = cfg.Title, cfg.Source, cfg.Aliases
	if err := readWatch(dir, "enabled.json", &s.Enabled); err != nil {
		return s, err
	}
	if op == "off" {
		s.Enabled = false
		if err := writeWatch(dir, "enabled.json", false); err != nil {
			return s, err
		}
	}
	if err := readWatch(dir, "index.json", &s.watchIndex); err != nil {
		return s, err
	}
	var verified *watchNotice
	if err := readWatch(dir, "verified.json", &verified); err != nil {
		return s, err
	}
	if verified != nil {
		s.Result = verified
		s.Warning = ""
	}
	if s.Result != nil && !cfg.valid(*s.Result) {
		return s, errWatchNotice
	}
	switch op {
	case "on":
		s.Enabled = true
		return s, writeWatch(dir, "enabled.json", true)
	case "off", "status":
		return s, nil
	case "import":
		if !s.Enabled {
			return s, errors.New("跟踪已暂停。")
		}
		if source == nil {
			return s, errWatchNotice
		}
		b, err := io.ReadAll(io.LimitReader(source, 300001))
		var n watchNotice
		if err != nil || len(b) > 300000 || json.Unmarshal(b, &n) != nil || !cfg.valid(n) {
			return s, errWatchNotice
		}
		s.Result = &n
		s.Warning = ""
		return s, writeWatch(dir, "verified.json", n)
	case "check":
		if !s.Enabled || s.Result != nil {
			return s, nil
		}
		s.Warning = ""
		if s.Remote {
			n, err := cfg.fetch(ctx)
			if err != nil {
				s.Warning = "暂时无法核对来源，请稍后重试。"
			} else {
				s.Result = n
			}
		}
		s.Checked = time.Now().Format(time.RFC3339)
		return s, writeWatch(dir, "index.json", s.watchIndex)
	default:
		return s, errors.New("不支持的跟踪操作。")
	}
}
func watchControl(w http.ResponseWriter, r *http.Request) {
	root, err := watchRoot()
	op := strings.TrimPrefix(r.URL.Path, "/control/watch/")
	if err == nil && op != "import" {
		if s, err := runWatch(r.Context(), root, op, nil); err == nil {
			jsonReply(w, s)
			return
		}
	}
	jsonReply(w, map[string]string{"error": "无法读取或保存本机关注，请检查本机配置和权限。"})
}
func watchCommand(op string) error {
	root, err := watchRoot()
	if err != nil {
		return err
	}
	s, err := runWatch(context.Background(), root, op, os.Stdin)
	if err != nil {
		return err
	}
	if err = json.NewEncoder(os.Stdout).Encode(s); err != nil {
		return err
	}
	if op == "check" && s.Warning != "" {
		return errors.New(s.Warning)
	}
	return nil
}
