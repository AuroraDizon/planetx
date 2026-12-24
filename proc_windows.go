package main

import (
	"os/exec"
	"syscall"
)

// detach: a program that keeps running on its own after Planet X closes
func detach(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000008 | 0x00000200} // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
}
