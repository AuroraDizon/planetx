//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

// detach: a program that keeps running on its own after Planet X closes
func detach(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{Setsid: true} }
