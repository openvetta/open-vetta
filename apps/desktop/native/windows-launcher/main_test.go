package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeExecutable(t *testing.T, root string, version string) string {
	t.Helper()
	target := executableForVersion(root, version)
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte("exe"), 0o755); err != nil {
		t.Fatal(err)
	}
	return target
}

func TestResolveLaunchTargetUsesActiveLocalVersion(t *testing.T) {
	installRoot := t.TempDir()
	localRoot := t.TempDir()
	writeExecutable(t, installRoot, "1.0.0")
	localTarget := writeExecutable(t, localRoot, "1.1.0")
	writePointer(filepath.Join(installRoot, "current.json"), versionPointer{Version: "1.0.0"})
	writePointer(filepath.Join(localRoot, "current.json"), versionPointer{Version: "1.1.0"})

	if target := resolveLaunchTarget(installRoot, localRoot); target != localTarget {
		t.Fatalf("expected %s, got %s", localTarget, target)
	}
}

func TestResolveLaunchTargetRollsBackPendingVersion(t *testing.T) {
	installRoot := t.TempDir()
	localRoot := t.TempDir()
	writeExecutable(t, installRoot, "1.0.0")
	previousTarget := writeExecutable(t, localRoot, "1.1.0")
	writeExecutable(t, localRoot, "1.2.0")
	writePointer(filepath.Join(installRoot, "current.json"), versionPointer{Version: "1.0.0"})
	writePointer(filepath.Join(localRoot, "current.json"), versionPointer{
		Version:         "1.2.0",
		PreviousVersion: "1.1.0",
		Pending:         true,
	})

	if target := resolveLaunchTarget(installRoot, localRoot); target != previousTarget {
		t.Fatalf("expected %s, got %s", previousTarget, target)
	}
}

func TestResolveLaunchTargetFallsBackToBundledVersion(t *testing.T) {
	installRoot := t.TempDir()
	localRoot := t.TempDir()
	bundledTarget := writeExecutable(t, installRoot, "1.0.0")
	writePointer(filepath.Join(installRoot, "current.json"), versionPointer{Version: "1.0.0"})
	writePointer(filepath.Join(localRoot, "current.json"), versionPointer{
		Version:         "1.1.0",
		PreviousVersion: "1.0.0",
		Pending:         true,
	})

	if target := resolveLaunchTarget(installRoot, localRoot); target != bundledTarget {
		t.Fatalf("expected %s, got %s", bundledTarget, target)
	}
}

func TestWatchStartupReportsEarlyNonZeroExit(t *testing.T) {
	result, err := watchStartup(exec.Command("sh", "-c", "exit 3"), 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	if !result.exitedEarly || result.exitCode != 3 {
		t.Fatalf("expected early exit with code 3, got %+v", result)
	}
}

func TestWatchStartupTreatsCleanExitAsEarlyZero(t *testing.T) {
	result, err := watchStartup(exec.Command("sh", "-c", "exit 0"), 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	if !result.exitedEarly || result.exitCode != 0 {
		t.Fatalf("expected early clean exit, got %+v", result)
	}
}

func TestWatchStartupStopsWatchingAfterWindow(t *testing.T) {
	command := exec.Command("sleep", "5")
	result, err := watchStartup(command, 100*time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	defer command.Process.Kill()
	if result.exitedEarly {
		t.Fatalf("expected the app to still be running, got %+v", result)
	}
}

func TestLaunchFailureMessageFollowsLanguage(t *testing.T) {
	dir := filepath.Join("C:", "Users", "me", ".vetta", "desktop-app")
	chinese := launchFailureMessage(true, -2147483645, dir)
	english := launchFailureMessage(false, -2147483645, dir)
	for _, message := range []string{chinese, english} {
		if !strings.Contains(message, "0x80000003") || !strings.Contains(message, dir) {
			t.Fatalf("message must carry the exit code and folder: %q", message)
		}
	}
	if !strings.Contains(chinese, "没能启动") || !strings.Contains(english, "could not start") {
		t.Fatalf("wrong language: %q / %q", chinese, english)
	}
}
