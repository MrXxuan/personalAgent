package main

import (
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed web/*
var assets embed.FS

func token() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

type desktop struct {
	key     string
	mu      sync.Mutex
	mobile  *http.Server
	address string
}

func jsonReply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(v)
}
func lanIP() string {
	devices, _ := net.Interfaces()
	for _, i := range devices {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 || (runtime.GOOS == "darwin" && !strings.HasPrefix(i.Name, "en")) {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			ip, _, e := net.ParseCIDR(a.String())
			if e == nil && ip.To4() != nil && ip.IsPrivate() {
				return ip.String()
			}
		}
	}
	return ""
}
func (d *desktop) phone(on bool) (string, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if !on {
		if d.mobile != nil {
			d.mobile.Close()
		}
		d.mobile = nil
		d.address = ""
		return "", nil
	}
	if d.mobile != nil {
		return d.address, nil
	}
	ip := lanIP()
	if ip == "" {
		return "", fmt.Errorf("未检测到局域网，请先连接 Wi-Fi")
	}
	l, e := net.Listen("tcp4", ip+":17629")
	if e != nil {
		return "", fmt.Errorf("无法开启手机访问，请检查局域网权限或端口占用")
	}
	path := "/" + token() + "/"
	host := l.Addr().String()
	d.mobile = server(host, path, nil)
	d.address = "http://" + host + path
	go d.mobile.Serve(l)
	return d.address, nil
}
func (d *desktop) control(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" || r.Header.Get("X-Zhiyu") != d.key || r.Header.Get("Origin") != "http://"+r.Host {
		http.Error(w, "Forbidden", 403)
		return
	}
	switch r.URL.Path {
	case "/control/mobile/start", "/control/mobile/stop":
		addr, err := d.phone(strings.HasSuffix(r.URL.Path, "/start"))
		if err != nil {
			jsonReply(w, map[string]string{"error": err.Error()})
			return
		}
		jsonReply(w, map[string]string{"address": addr})
	case "/control/status":
		d.mu.Lock()
		defer d.mu.Unlock()
		jsonReply(w, map[string]any{"address": d.address, "platform": runtime.GOOS, "apps": windowsApps(), "codex": cliPath() != "", "model": currentModel(), "watchConfigured": watchConfigured()})
	case "/control/video":
		writeCloudVideo(w, r)
	case "/control/article":
		writeArticle(w, r)
	case "/control/analysis":
		writeAnalysis(w, r)
	case "/control/watch/status", "/control/watch/on", "/control/watch/off", "/control/watch/check":
		watchControl(w, r)
	case "/control/open":
		key := r.URL.Query().Get("id")
		for _, app := range windowsApps() {
			if app.ID == key {
				cmd := exec.Command(app.Path)
				if err := cmd.Start(); err == nil {
					go cmd.Wait()
					jsonReply(w, true)
					return
				}
			}
		}
		http.Error(w, "Unavailable", 404)
	default:
		http.NotFound(w, r)
	}
}

type WinApp struct {
	ID, Name string
	Path     string `json:"-"`
}

func windowsApps() []WinApp {
	if runtime.GOOS != "windows" {
		return nil
	}
	var apps []WinApp
	for _, app := range []WinApp{
		{"calc", "计算器", `%SystemRoot%\System32\calc.exe`},
		{"notepad", "记事本", `%SystemRoot%\System32\notepad.exe`},
		{"explorer", "文件管理", `%SystemRoot%\explorer.exe`},
		{"edge", "Edge", `%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe`},
		{"paint", "画图", `%SystemRoot%\System32\mspaint.exe`},
		{"chrome", "Chrome", `%ProgramFiles%\Google\Chrome\Application\chrome.exe`},
		{"code", "VS Code", `%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe`},
		{"wechat", "微信", `%ProgramFiles%\Tencent\Weixin\Weixin.exe`},
	} {
		parts := strings.Split(app.Path, "%")
		root := os.Getenv(parts[1])
		if root == "" {
			continue
		}
		app.Path = filepath.Join(root, parts[2])
		if s, err := os.Stat(app.Path); err == nil && !s.IsDir() {
			apps = append(apps, app)
		}
	}
	return apps
}
func server(host, prefix string, d *desktop) *http.Server {
	mux := http.NewServeMux()
	sub, _ := fs.Sub(assets, "web")
	mux.HandleFunc("/board/", boardHandler)
	mux.Handle("/", http.FileServer(http.FS(sub)))
	mux.HandleFunc("/sources", func(w http.ResponseWriter, r *http.Request) { jsonReply(w, sources) })
	mux.HandleFunc("/feed/", func(w http.ResponseWriter, r *http.Request) {
		for _, s := range sources {
			if r.URL.Path == "/feed/"+s.ID {
				f, err := getFeed(s)
				if err != nil {
					log.Println(s.ID, err)
					http.Error(w, "Source unavailable", 502)
					return
				}
				jsonReply(w, f)
				return
			}
		}
		http.NotFound(w, r)
	})
	mux.HandleFunc("/control/", func(w http.ResponseWriter, r *http.Request) {
		if d == nil {
			http.NotFound(w, r)
			return
		}
		d.control(w, r)
	})
	router := http.StripPrefix(strings.TrimSuffix(prefix, "/"), mux)
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		allowPost := r.Method == "POST" && (r.URL.Path == prefix+"board/papers" || d != nil && strings.HasPrefix(r.URL.Path, "/control/"))
		if r.Host != host || !strings.HasPrefix(r.URL.Path, prefix) || (r.Method != "GET" && r.Method != "HEAD" && !allowPost) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://img.ithome.com https://s3.ifanr.com https://cdn.arstechnica.net https://*.steamstatic.com https://lain.bgm.tv https://*.hdslb.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
		if r.URL.Path == prefix+"studio-frame.html" {
			// Sandboxed frames have an opaque origin. WebKit cannot resolve
			// 'self' there, so only allow this server's exact bridge file.
			w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src http://"+host+prefix+"studio-frame.js; worker-src blob:; connect-src 'none'; frame-ancestors 'self'; sandbox allow-scripts; base-uri 'none'; form-action 'none'")
		}
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		router.ServeHTTP(w, r)
	})
	return &http.Server{Handler: h, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 150 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
}
func main() {
	watch := flag.String("watch", "", "Local watch: on, off, check, status or import from stdin")
	native := flag.Bool("native", false, "Run for the lifetime of the parent application")
	flag.Parse()
	if *watch != "" {
		if err := watchCommand(*watch); err != nil {
			log.Fatal(err)
		}
		return
	}
	l, err := net.Listen("tcp4", "127.0.0.1:17628")
	if err != nil {
		log.Fatal("个人助理已打开或本机端口 17628 被占用。")
	}
	host := l.Addr().String()
	d := &desktop{key: token()}
	srv := server(host, "/", d)
	address := "http://" + host + "/#" + d.key
	if *native {
		go func() { io.Copy(io.Discard, os.Stdin); srv.Close() }()
		fmt.Println(address)
	} else {
		fmt.Println("个人助理 · 保持此窗口开启，关闭窗口即可退出。")
		fmt.Println(address)
		if runtime.GOOS == "windows" {
			var launched bool
			for _, app := range windowsApps() {
				if app.ID == "edge" || app.ID == "chrome" {
					if exec.Command(app.Path, "--app="+address).Start() == nil {
						launched = true
						break
					}
				}
			}
			if !launched {
				exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", address).Start()
			}
		}
	}
	if err := srv.Serve(l); err != http.ErrServerClosed {
		log.Fatal(err)
	}
	d.phone(false)
}
