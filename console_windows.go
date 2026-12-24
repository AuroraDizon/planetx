package main

import (
	"os/exec"
	"syscall"
)

// hideConsole: run a command-line program without a black window flashing up
func hideConsole(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
