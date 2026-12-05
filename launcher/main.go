//go:build windows

package main

import (
	"crypto/sha256"
	"embed"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

//go:embed site
var assets embed.FS

const address = "127.0.0.1:43817"
const home = "http://" + address + "/"
const marker = ".kaoyanread-portable"

func openBrowser() error {
	verb, _ := syscall.UTF16PtrFromString("open")
	url, _ := syscall.UTF16PtrFromString(home)
	result, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(
		0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(url)), 0, 0, 1)
	if result <= 32 {
		return fmt.Errorf("默认浏览器未能打开，请复制到浏览器：%s", home)
	}
	return nil
}

func running(id string) bool {
	client := http.Client{Timeout: time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Get(home + marker)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 200))
	return err == nil && response.StatusCode == http.StatusOK && string(data) == id
}

func launch(noBrowser bool) error {
	site, err := fs.Sub(assets, "site")
	if err != nil {
		return err
	}
	index, err := fs.ReadFile(site, "index.html")
	if err != nil {
		return err
	}
	id := fmt.Sprintf("KaoyanRead/%x", sha256.Sum256(index))
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		if running(id) {
			if !noBrowser {
				return openBrowser()
			}
			return nil
		}
		return fmt.Errorf("本机端口 43817 无法使用。请先关闭旧版阅读器或占用该端口的程序，再双击启动。阅读记录仍保存在原浏览器中。")
	}
	defer listener.Close()
	files := http.FileServer(http.FS(site))
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if r.Host != address {
				http.Error(w, "Invalid host", http.StatusBadRequest)
				return
			}
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				http.Error(w, "Method not allowed", 405)
				return
			}
			if r.URL.Path == "/"+marker {
				fmt.Fprint(w, id)
				return
			}
			if strings.HasSuffix(r.URL.Path, "/") && r.URL.Path != "/" {
				http.NotFound(w, r)
				return
			}
			files.ServeHTTP(w, r)
		})}
	done := make(chan error, 1)
	go func() { done <- server.Serve(listener) }()
	if !running(id) {
		return fmt.Errorf("阅读服务启动失败，请关闭本窗口并重试。")
	}
	fmt.Printf("KaoyanRead 已就绪：%s\n阅读期间请保持本窗口开启。结束阅读后，关闭本窗口即可退出。\n", home)
	if !noBrowser {
		if err := openBrowser(); err != nil {
			fmt.Println(err)
		}
	}
	return <-done
}

func main() {
	flagNoBrowser := flag.Bool("no-browser", false, "serve without opening a browser")
	flag.Parse()
	syscall.NewLazyDLL("kernel32.dll").NewProc("SetConsoleOutputCP").Call(65001)
	if err := launch(*flagNoBrowser); err != nil {
		fmt.Fprintln(os.Stderr, err)
		if !*flagNoBrowser {
			fmt.Println("按回车键关闭。")
			fmt.Scanln()
		}
		os.Exit(1)
	}
}
