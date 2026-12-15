package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"time"
)

const executableName = "Vetta.exe"

var versionPattern = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$`)

type versionPointer struct {
	Version         string `json:"version"`
	PreviousVersion string `json:"previousVersion,omitempty"`
	Pending         bool   `json:"pending,omitempty"`
}

func isValidVersion(version string) bool {
	return version != "." && version != ".." && versionPattern.MatchString(version)
}

func readPointer(path string) (versionPointer, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return versionPointer{}, err
	}
	var pointer versionPointer
	if err := json.Unmarshal(data, &pointer); err != nil {
		return versionPointer{}, err
	}
	if !isValidVersion(pointer.Version) {
		return versionPointer{}, errors.New("invalid version pointer")
	}
	if pointer.PreviousVersion != "" && !isValidVersion(pointer.PreviousVersion) {
		return versionPointer{}, errors.New("invalid previous version pointer")
	}
	return pointer, nil
}

func executableForVersion(root string, version string) string {
	return filepath.Join(root, "versions", version, executableName)
}

func existingExecutable(root string, version string) string {
	if !isValidVersion(version) {
		return ""
	}
	target := executableForVersion(root, version)
	info, err := os.Stat(target)
	if err != nil || info.IsDir() {
		return ""
	}
	return target
}

func writePointer(path string, pointer versionPointer) {
	data, err := json.Marshal(pointer)
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(path), 0o755)
	_ = os.WriteFile(path, append(data, '\n'), 0o644)
}

func resolveLaunchTarget(installRoot string, localRoot string) string {
	localPointerPath := filepath.Join(localRoot, "current.json")
	if pointer, err := readPointer(localPointerPath); err == nil {
		if pointer.Pending {
			if previous := existingExecutable(localRoot, pointer.PreviousVersion); previous != "" {
				writePointer(localPointerPath, versionPointer{Version: pointer.PreviousVersion})
				return previous
			}
			_ = os.Remove(localPointerPath)
		} else if target := existingExecutable(localRoot, pointer.Version); target != "" {
			return target
		}
	}

	bundledPointer, err := readPointer(filepath.Join(installRoot, "current.json"))
	if err != nil {
		return ""
	}
	return existingExecutable(installRoot, bundledPointer.Version)
}

// Chromium 在拉起 GPU / 渲染进程时的致命错误、安全软件直接结束进程，都会让 Electron
// 在窗口出现前就退出，用户只看到「点了没反应」。启动后这段时间内非零退出就当作启动失败。
// 正常退出（第二实例交给已运行的实例、更新后重启）退出码都是 0。
const startupWatchWindow = 10 * time.Second

type startupResult struct {
	exitedEarly bool
	exitCode    int
}

func watchStartup(command *exec.Cmd, window time.Duration) (startupResult, error) {
	// Do NOT set HideWindow / STARTF_USESHOWWINDOW+SW_HIDE.
	// That overrides the child GUI process's first ShowWindow and leaves the
	// Electron main window with WS_VISIBLE cleared (tray-only, no UI).
	// Launcher itself is built with -H=windowsgui so no console flashes.
	if err := command.Start(); err != nil {
		return startupResult{}, err
	}
	exited := make(chan int, 1)
	go func() {
		_ = command.Wait()
		// 拿不到退出状态时判断不了是不是失败，按正常退出处理，不弹窗打扰。
		code := 0
		if command.ProcessState != nil {
			code = command.ProcessState.ExitCode()
		}
		exited <- code
	}()
	select {
	case code := <-exited:
		return startupResult{exitedEarly: true, exitCode: code}, nil
	case <-time.After(window):
		return startupResult{}, nil
	}
}

// 和桌面端 getVettaHomePath 同一套规则：VETTA_HOME 优先，否则 ~/<VETTA_CONFIG_DIR 或 .vetta>。
func vettaHomePath() string {
	if explicit := os.Getenv("VETTA_HOME"); explicit != "" {
		return explicit
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	dirName := os.Getenv("VETTA_CONFIG_DIR")
	if dirName == "" {
		dirName = ".vetta"
	}
	return filepath.Join(home, dirName)
}

// 日志在 logs/，崩溃转储在 crash-dumps/，同属这个目录。
func diagnosticsDir() string {
	return filepath.Join(vettaHomePath(), "desktop-app")
}

func launchFailureMessage(chinese bool, exitCode int, dir string) string {
	code := uint32(exitCode)
	if chinese {
		return fmt.Sprintf("Vetta 没能启动（退出代码 0x%08X）。\n\n"+
			"常见原因是安全软件拦截了 Vetta，或显卡驱动异常。可以把 Vetta 的安装目录加入安全软件的信任列表后再试。\n\n"+
			"反馈问题时，请附上这个目录里的日志和崩溃转储：\n%s\n\n"+
			"现在打开这个目录吗？", code, dir)
	}
	return fmt.Sprintf("Vetta could not start (exit code 0x%08X).\n\n"+
		"This is usually caused by security software blocking Vetta, or by a graphics driver problem. "+
		"Try adding the Vetta install folder to your security software's allow list, then start Vetta again.\n\n"+
		"When reporting the problem, please attach the logs and crash dumps from this folder:\n%s\n\n"+
		"Open this folder now?", code, dir)
}

func main() {
	launcherPath, err := os.Executable()
	if err != nil {
		return
	}
	localAppData, err := os.UserCacheDir()
	if err != nil {
		return
	}
	installRoot := filepath.Dir(launcherPath)
	localRoot := filepath.Join(localAppData, "Vetta")
	target := resolveLaunchTarget(installRoot, localRoot)
	if target == "" {
		return
	}
	command := exec.Command(target, os.Args[1:]...)
	command.Dir = filepath.Dir(target)
	result, err := watchStartup(command, startupWatchWindow)
	if err != nil || !result.exitedEarly || result.exitCode == 0 {
		return
	}
	dir := diagnosticsDir()
	if confirmOpenFolder(launchFailureMessage(systemUILanguageIsChinese(), result.exitCode, dir)) {
		_ = os.MkdirAll(dir, 0o755)
		openFolder(dir)
	}
}
