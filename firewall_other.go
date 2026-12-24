//go:build !windows

package main

import "errors"

func firewallOpen() bool  { return false }
func askFirewall() error  { return errors.New("this is only needed on Windows") }
func openFirewall() error { return errors.New("this is only needed on Windows") }
