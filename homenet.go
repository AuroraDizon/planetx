package main

/* Which of this computer's addresses can players on the same Wi-Fi use? PCs often have more than one:
   a VPN's (10.2.0.2, say), Tailscale's, and made-up networks of Hyper-V, WSL or VirtualBox. Only the
   Wi-Fi's or network cable's own address works for other devices at home. */

import (
	"net"
	"regexp"
	"sort"
	"strings"
)

type homeNet struct {
	ip, name string
	kind     string // home, tailscale, vpn or virtual
	score    int
}

var (
	reVPN     = regexp.MustCompile(`(?i)vpn|proton|nord|mullvad|surfshark|expressvpn|windscribe|wireguard|^wg\d|^tun|^tap|^utun|^ppp|openvpn|cloudflare|warp|zerotier|hamachi|anyconnect|wintun`)
	reVirtual = regexp.MustCompile(`(?i)vethernet|virtual|vmware|vmnet|vbox|hyper-v|wsl|docker|podman|^br-|^veth|^virbr|^lxc|^cni|bluetooth`)
	reReal    = regexp.MustCompile(`(?i)wi-?fi|wlan|wireless|ethernet|^wl|^en|^eth`)
)

// judgeNet says what kind of network an address belongs to. A tunnel has no hardware address, and
// VPNs hand out a single address (a /32) instead of a place in a network.
func judgeNet(name, mac, ip string, ones int, p2p bool) homeNet {
	n := homeNet{ip: ip, name: name, kind: "home"}
	p := net.ParseIP(ip).To4()
	switch {
	case p == nil:
		n.kind = ""
	case p[0] == 100 && p[1]&0xC0 == 64:
		n.kind = "vpn"
		if strings.Contains(strings.ToLower(name), "tailscale") {
			n.kind = "tailscale"
		}
	case !p.IsPrivate():
		n.kind = ""
	case reVPN.MatchString(name) || p2p || mac == "" || ones >= 31:
		n.kind = "vpn"
	case reVirtual.MatchString(name) || strings.HasPrefix(mac, "0a:00:27") || strings.HasPrefix(mac, "00:15:5d") || strings.HasPrefix(mac, "00:50:56") || strings.HasPrefix(ip, "192.168.56."):
		n.kind = "virtual"
	}
	if reReal.MatchString(name) {
		n.score += 2
	}
	return n
}

// homeNets lists this computer's addresses, the likeliest home address first.
func homeNets() []homeNet {
	out := []homeNet{}
	way := "" // the address this computer uses to get to the internet; nothing is sent to find out
	if c, err := net.Dial("udp4", "192.0.2.1:9"); err == nil {
		if a, ok := c.LocalAddr().(*net.UDPAddr); ok {
			way = a.IP.String()
		}
		c.Close()
	}
	ifs, _ := net.Interfaces()
	for _, in := range ifs {
		if in.Flags&net.FlagUp == 0 || in.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := in.Addrs()
		for _, a := range addrs {
			n, ok := a.(*net.IPNet)
			if !ok || n.IP.To4() == nil {
				continue
			}
			ones, _ := n.Mask.Size()
			h := judgeNet(in.Name, in.HardwareAddr.String(), n.IP.String(), ones, in.Flags&net.FlagPointToPoint != 0)
			if h.kind == "" {
				continue
			}
			if h.ip == way {
				h.score++
			}
			out = append(out, h)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].score > out[j].score })
	return out
}
