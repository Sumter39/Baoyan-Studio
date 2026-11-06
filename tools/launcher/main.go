// 保研 Studio 启动器
// 双击 -> 启动本地 Next.js 生产服务（app/node.exe app/server.js）-> 打开默认浏览器
// 关闭本窗口即退出服务（子进程随 Job Object 一起结束）
package main

import (
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const port = "3001"
const url = "http://127.0.0.1:" + port

var (
	kernel32                     = syscall.NewLazyDLL("kernel32.dll")
	procCreateJobObjectW         = kernel32.NewProc("CreateJobObjectW")
	procSetInformationJobObject  = kernel32.NewProc("SetInformationJobObject")
	procAssignProcessToJobObject = kernel32.NewProc("AssignProcessToJobObject")
	procSetConsoleOutputCP       = kernel32.NewProc("SetConsoleOutputCP")
	procSetConsoleTitleW         = kernel32.NewProc("SetConsoleTitleW")
)

// 对应 Win32 JOBOBJECT_EXTENDED_LIMIT_INFORMATION（64 位布局）
type joBasic struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	_                       uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	_                       uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type ioCounters struct {
	ReadOperationCount  uint64
	WriteOperationCount uint64
	OtherOperationCount uint64
	ReadTransferCount   uint64
	WriteTransferCount  uint64
	OtherTransferCount  uint64
}

type joExtended struct {
	Basic              joBasic
	IO                 ioCounters
	ProcessMemoryLimit uintptr
	JobMemoryLimit     uintptr
	PeakProcessMemory  uintptr
	PeakJobMemory      uintptr
}

const jobObjectExtendedLimitInformation = 9
const jobObjectLimitKillOnJobClose = 0x2000

// 把子进程绑进 Job，父进程被强杀（关窗口）时系统自动结束子进程
func attachJob(pid int) {
	h, _, _ := procCreateJobObjectW.Call(0, 0)
	if h == 0 {
		return
	}
	var info joExtended
	info.Basic.LimitFlags = jobObjectLimitKillOnJobClose
	procSetInformationJobObject.Call(h, jobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info))
	ph, err := syscall.OpenProcess(0x1F0FFF, false, uint32(pid))
	if err != nil {
		return
	}
	defer syscall.CloseHandle(ph)
	procAssignProcessToJobObject.Call(h, uintptr(ph))
}

func portOpen() bool {
	c, err := net.DialTimeout("tcp", "127.0.0.1:"+port, 400*time.Millisecond)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

// 服务真正可响应用户请求（不只是端口 listen）
func httpReady() bool {
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	resp, err := client.Get(url + "/")
	if err != nil {
		return false
	}
	resp.Body.Close()
	return true
}

func openBrowser() {
	cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	_ = cmd.Start()
}

func fail(msg string) {
	fmt.Println()
	fmt.Println("启动失败：" + msg)
	fmt.Println("按回车键退出...")
	fmt.Scanln()
	os.Exit(1)
}

// parseEnvFile 解析 KEY=VALUE 形式的 .env：跳过空行与 # 注释，去掉值两侧的引号
func parseEnvFile(p string) map[string]string {
	m := map[string]string{}
	b, err := os.ReadFile(p)
	if err != nil {
		return m
	}
	s := strings.TrimPrefix(string(b), "\ufeff")
	for _, line := range strings.Split(s, "\n") {
		line = strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		i := strings.Index(line, "=")
		if i <= 0 {
			continue
		}
		k := strings.TrimSpace(line[:i])
		v := strings.TrimSpace(line[i+1:])
		v = strings.Trim(v, "\"'")
		if k != "" {
			m[k] = v
		}
	}
	return m
}

func toPosix(s string) string {
	return strings.ReplaceAll(s, "\\", "/")
}

func main() {
	procSetConsoleOutputCP.Call(65001)
	title, _ := syscall.UTF16PtrFromString("保研 Studio")
	procSetConsoleTitleW.Call(uintptr(unsafe.Pointer(title)))

	exe, err := os.Executable()
	if err != nil {
		fail("无法定位程序位置")
	}
	root := filepath.Dir(exe)
	appDir := filepath.Join(root, "app")
	nodeExe := filepath.Join(appDir, "node.exe")
	serverJS := filepath.Join(appDir, "server.js")

	if _, err := os.Stat(nodeExe); err != nil {
		fail("缺少 app\\node.exe，请确认解压完整（app 文件夹需与本程序在同一目录）")
	}
	if _, err := os.Stat(serverJS); err != nil {
		fail("缺少 app\\server.js，请确认解压完整")
	}

	// 数据源：.env 里 DATA_DIR 写数据目录本身；三件套在该目录下派生，缺配置直接拒绝启动
	envPath := filepath.Join(root, ".env")
	if _, err := os.Stat(envPath); err != nil {
		fail("缺少配置文件：" + envPath + "\n\n里面至少要有一行：\n  DATA_DIR=\"data\"")
	}
	cfg := parseEnvFile(envPath)

	resolveUnderRoot := func(v string) string {
		if filepath.IsAbs(v) {
			return filepath.Clean(v)
		}
		return filepath.Join(root, v)
	}

	dataDirRaw := strings.TrimSpace(cfg["DATA_DIR"])
	if dataDirRaw == "" {
		fail("配置文件缺少 DATA_DIR：" + envPath + "\n\n写一行即可（相对本目录或绝对路径）：\n  DATA_DIR=\"data\"\n  DATA_DIR=\"data_mock\"")
	}
	dataDir := resolveUnderRoot(dataDirRaw)

	dbPath := filepath.Join(dataDir, "app.db")
	if v := strings.TrimSpace(cfg["APP_DB_URL"]); v != "" {
		if !strings.HasPrefix(strings.ToLower(v), "file:") {
			fail("APP_DB_URL 必须以 file: 开头，当前值：" + v)
		}
		dbPath = resolveUnderRoot(v[len("file:"):])
	}
	uploadDir := filepath.Join(dataDir, "uploads")
	if v := strings.TrimSpace(cfg["APP_UPLOAD_DIR"]); v != "" {
		uploadDir = resolveUnderRoot(v)
	}
	secretPath := filepath.Join(dataDir, ".mail-secret")
	if v := strings.TrimSpace(cfg["APP_SECRET_FILE"]); v != "" {
		secretPath = resolveUnderRoot(v)
	}

	// 目录必须已存在：不自动创建，路径写错就当场停下
	for _, d := range []string{dataDir, uploadDir} {
		if st, err := os.Stat(d); err != nil || !st.IsDir() {
			fail("数据目录不存在：" + d + "\n\n请检查 .env 里 DATA_DIR 的写法，或先手动创建该目录。")
		}
	}

	modeName := "自定义数据"
	switch base := strings.ToLower(filepath.Base(dataDir)); {
	case base == "data":
		modeName = "真实数据"
	case strings.Contains(base, "mock") || strings.Contains(base, "demo") || strings.Contains(base, "fake"):
		modeName = "演示数据"
	}

	fmt.Println("保研 Studio 正在启动，请稍候...")
	fmt.Println()

	// 已有实例在跑：直接开浏览器
	if portOpen() {
		fmt.Println("检测到服务已在运行，直接在浏览器打开。")
		openBrowser()
		fmt.Println()
		fmt.Println("如需彻底停止，请关闭之前那个命令窗口。")
		fmt.Println("按回车键关闭本窗口（不影响已运行的服务）...")
		fmt.Scanln()
		return
	}

	logPath := filepath.Join(dataDir, "server.log")
	logFile, _ := os.Create(logPath)
	defer func() {
		if logFile != nil {
			logFile.Close()
		}
	}()

	cmd := exec.Command(nodeExe, serverJS)
	cmd.Dir = appDir
	env := os.Environ()
	// 三个路径以绝对形式注入，Node 侧直接用；.env 里的相对路径已按本目录换算过
	env = append(env, "PORT="+port, "HOSTNAME=127.0.0.1", "NODE_ENV=production",
		"APP_DB_URL=file:"+toPosix(dbPath),
		"APP_UPLOAD_DIR="+toPosix(uploadDir),
		"APP_SECRET_FILE="+toPosix(secretPath))
	cmd.Env = env
	if logFile != nil {
		cmd.Stdout = logFile
		cmd.Stderr = logFile
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
	if err := cmd.Start(); err != nil {
		fail("无法启动内置运行时：" + err.Error())
	}
	attachJob(cmd.Process.Pid)

	// 等待服务就绪（最多 90 秒）
	deadline := time.Now().Add(90 * time.Second)
	ready := false
	for time.Now().Before(deadline) {
		if portOpen() && httpReady() {
			ready = true
			break
		}
		time.Sleep(400 * time.Millisecond)
	}
	if !ready {
		fmt.Println("服务未能在 90 秒内就绪，日志：" + logPath)
		fmt.Println("按回车键退出...")
		fmt.Scanln()
		_ = cmd.Process.Kill()
		os.Exit(1)
	}

	openBrowser()
	fmt.Println("已启动：" + url)
	fmt.Println("浏览器已自动打开；若未打开，请手动访问上面的地址。")
	fmt.Println()
	fmt.Println("数据目录：" + dataDir + "（" + modeName + "）")
	fmt.Println("配置文件：本目录下 .env（三行路径全部显式写，改完重开本程序生效）")
	fmt.Println("【关闭本窗口即退出程序】")
	fmt.Println()

	_, _ = cmd.Process.Wait()
	fmt.Println("服务已退出，按回车键关闭窗口...")
	fmt.Scanln()
}
