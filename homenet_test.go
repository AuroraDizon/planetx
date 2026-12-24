package main

import "testing"

func TestJudgeNet(t *testing.T) {
	for _, c := range []struct {
		name, mac, ip string
		ones          int
		p2p           bool
		want          string
	}{
		{"Wi-Fi", "3c:7c:3f:11:22:33", "192.168.1.20", 24, false, "home"},
		{"Ethernet", "3c:7c:3f:11:22:33", "10.0.0.14", 24, false, "home"},
		{"wlp3s0", "3c:7c:3f:11:22:33", "172.16.4.9", 16, false, "home"},
		{"ProtonVPN", "", "10.2.0.2", 32, false, "vpn"},
		{"Ethernet 4", "", "10.2.0.2", 32, false, "vpn"},
		{"Local Area Connection", "", "10.8.0.6", 24, true, "vpn"},
		{"Tailscale", "", "100.101.102.103", 32, false, "tailscale"},
		{"tailscale0", "", "100.64.0.9", 32, true, "tailscale"},
		{"vEthernet (WSL)", "00:15:5d:aa:bb:cc", "172.24.32.1", 20, false, "virtual"},
		{"Ethernet 2", "0a:00:27:00:00:05", "192.168.56.1", 24, false, "virtual"},
		{"Ethernet", "3c:7c:3f:11:22:33", "169.254.3.4", 16, false, ""},
	} {
		if g := judgeNet(c.name, c.mac, c.ip, c.ones, c.p2p).kind; g != c.want {
			t.Errorf("%s %s: got %q, want %q", c.name, c.ip, g, c.want)
		}
	}
}
