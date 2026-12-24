package main

/* Windows Firewall. The first time a program listens, Windows asks whether to allow it. If somebody
   presses Cancel there, or the Wi-Fi is set to "Public", Windows blocks players on the same Wi-Fi
   without another word. "Let players on this Wi-Fi in" fixes that: it starts this program once more
   as administrator (Windows asks first) with --open-firewall, which adds one rule for this program,
   only for the local network and Tailscale. */

import (
	"errors"
	"fmt"
	"hash/crc32"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

func netsh(args ...string) error {
	c := exec.Command("netsh", append([]string{"advfirewall", "firewall"}, args...)...)
	hideConsole(c)
	return c.Run()
}

// firewallRule: the rule's name, one for each place the program is kept in.
func firewallRule(exe string) string {
	return fmt.Sprintf("Planet X %08x", crc32.ChecksumIEEE([]byte(strings.ToLower(exe))))
}

func firewallOpen() bool {
	exe, err := os.Executable()
	return err == nil && netsh("show", "rule", "name="+firewallRule(exe)) == nil
}

// openFirewall does the work; it needs an administrator. Blocks win over permissions in Windows
// Firewall, so the ones Windows made for this program go first.
func openFirewall() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	netsh("delete", "rule", "name=all", "dir=in", "program="+exe)
	return netsh("add", "rule", "name="+firewallRule(exe), "dir=in", "action=allow", "program="+exe,
		"remoteip=localsubnet,100.64.0.0/10", "profile=any", "enable=yes")
}

func askFirewall() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	verb, _ := syscall.UTF16PtrFromString("runas")
	file, err := syscall.UTF16PtrFromString(exe)
	if err != nil {
		return err
	}
	args, _ := syscall.UTF16PtrFromString("--open-firewall")
	r, _, _ := procShellExecute.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(file)), uintptr(unsafe.Pointer(args)), 0, 0)
	if r <= 32 {
		return errors.New("Windows didn't allow it. Press the button again and choose Yes.")
	}
	for i := 0; i < 20; i++ {
		if firewallOpen() {
			return nil
		}
		time.Sleep(500 * time.Millisecond)
	}
	return errors.New("Windows Firewall didn't take the change. Another security program may be in charge of it.")
}
