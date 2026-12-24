package main

// Gives Planet X's window its own place on the taskbar. The window is an Edge (or Chrome) app
// window, and Windows groups those by an ID that Edge makes up from the address (127.0.0.1) and
// the profile's folder name, so another app made the same way shared the
// button and its icon. Here each Planet X window gets Planet X's own ID, name and icon.

import (
	"os"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

var (
	procSHGetPropertyStoreForWindow = syscall.NewLazyDLL("shell32.dll").NewProc("SHGetPropertyStoreForWindow")
	procCoInitializeEx              = syscall.NewLazyDLL("ole32.dll").NewProc("CoInitializeEx")
	appIDOnce                       sync.Once
)

type winGUID struct {
	D1     uint32
	D2, D3 uint16
	D4     [8]byte
}
type propKey struct {
	fmtid winGUID
	pid   uint32
}

// PROPVARIANT holding a string (VT_LPWSTR)
type propVariant struct {
	vt         uint16
	r1, r2, r3 uint16
	val        uintptr
	pad        uintptr
}

var (
	iidPropertyStore = winGUID{0x886d8eeb, 0x8cf2, 0x4446, [8]byte{0x8d, 0x02, 0xcd, 0xba, 0x1d, 0xbd, 0xcf, 0x99}}
	fmtAppUserModel  = winGUID{0x9F4C2855, 0x9F79, 0x4B39, [8]byte{0xA8, 0xD0, 0xE1, 0xD4, 0x2D, 0xE1, 0xD5, 0xF3}}
)

const planetXAppID = "PlanetX.Desktop"

// tagWindow sets the taskbar ID, the name and the icon for one window.
func tagWindow(hwnd uintptr, exe string) bool {
	var obj *struct{ vtbl *[8]uintptr }
	if r, _, _ := procSHGetPropertyStoreForWindow.Call(hwnd, uintptr(unsafe.Pointer(&iidPropertyStore)), uintptr(unsafe.Pointer(&obj))); r != 0 || obj == nil {
		return false
	}
	vtbl, store := obj.vtbl, uintptr(unsafe.Pointer(obj))
	defer syscall.SyscallN(vtbl[2], store) // Release
	set := func(pid uint32, s string) {
		p, _ := syscall.UTF16PtrFromString(s)
		key := propKey{fmtAppUserModel, pid}
		v := propVariant{vt: 31, val: uintptr(unsafe.Pointer(p))}                                    // VT_LPWSTR
		syscall.SyscallN(vtbl[6], store, uintptr(unsafe.Pointer(&key)), uintptr(unsafe.Pointer(&v))) // SetValue
		runtime.KeepAlive(p)
	}
	// the name, command and icon first: Windows reads them when the ID changes
	set(2, `"`+exe+`"`)   // RelaunchCommand (pinning it starts Planet X)
	set(4, "Planet X")   // RelaunchDisplayNameResource
	set(3, exe+",0")      // RelaunchIconResource: the icon inside PlanetX.exe
	set(5, planetXAppID) // ID
	return true
}

// watchWindowIDs keeps giving new Planet X windows their own taskbar button, for as long as
// the app runs.
func watchWindowIDs() {
	appIDOnce.Do(func() {
		exe, err := os.Executable()
		if err != nil {
			return
		}
		go func() {
			runtime.LockOSThread()
			procCoInitializeEx.Call(0, 2) // COINIT_APARTMENTTHREADED
			done := map[uintptr]bool{}
			for i := 0; ; i++ {
				eachWindow(func(hwnd uintptr) {
					if done[hwnd] {
						return
					}
					cls := make([]uint16, 64)
					procGetClassNameW.Call(hwnd, uintptr(unsafe.Pointer(&cls[0])), 64)
					if syscall.UTF16ToString(cls) != "Chrome_WidgetWin_1" || !isPlanetXTitle(windowText(hwnd)) {
						return
					}
					if tagWindow(hwnd, exe) {
						done[hwnd] = true
					}
				})
				if i%100 == 99 { // forget closed windows now and then
					done = map[uintptr]bool{}
				}
				if i < 60 {
					time.Sleep(500 * time.Millisecond) // quickly while the window is opening
				} else {
					time.Sleep(3 * time.Second)
				}
			}
		}()
	})
}

// Planet X's window titles: "Planet X", or "<room> · Planet X" and the like.
func isPlanetXTitle(t string) bool {
	return t == "Planet X" || strings.HasSuffix(t, "Planet X") || strings.HasPrefix(t, "Planet X")
}
