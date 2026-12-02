export const PYTHON_DESKTOP_AGENT_CODE = `"""
Jarvis Local Desktop Companion Agent
Runs on your own PC/Mac to execute real mouse, keyboard, and Photoshop JSX commands
sent from the Jarvis web app over localhost WebSocket (ws://127.0.0.1:8765).

Install dependencies once:
    pip install pyautogui websockets

Run:
    python jarvis_desktop_agent.py

Safety: Move your mouse cursor to the top-left corner of your screen at any time
to immediately trigger PyAutoGUI failsafe and abort.
"""

import asyncio
import glob
import json
import os
import platform
import shutil
import subprocess
import tempfile
import pyautogui
import websockets

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.08


def find_photoshop_windows() -> str | None:
    patterns = [
        r"C:\Program Files\Adobe\Adobe Photoshop*\Photoshop.exe",
        r"C:\Program Files\Adobe\*\Photoshop.exe",
        r"C:\Program Files (x86)\Adobe\Adobe Photoshop*\Photoshop.exe",
    ]
    for pattern in patterns:
        matches = sorted(glob.glob(pattern), reverse=True)
        if matches:
            return matches[0]
    which_ps = shutil.which("Photoshop.exe") or shutil.which("photoshop")
    if which_ps:
        return which_ps
    try:
        import winreg  # type: ignore
        with winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Photoshop.exe",
        ) as key:
            val, _ = winreg.QueryValueEx(key, "")
            if val and os.path.exists(val):
                return val
    except Exception:
        pass
    return None


def find_photoshop_macos() -> str | None:
    matches = sorted(glob.glob("/Applications/Adobe Photoshop*.app"), reverse=True)
    if matches:
        return matches[0]
    nested = sorted(
        glob.glob("/Applications/Adobe Photoshop*/Adobe Photoshop*.app"), reverse=True
    )
    if nested:
        return nested[0]
    return None


def open_desktop_app(raw_name: str) -> tuple[bool, str]:
    app_key = raw_name.strip().lower()
    system = platform.system()

    if "photoshop" in app_key or app_key in ("ps", "adobe ps"):
        if system == "Darwin":
            app_path = find_photoshop_macos()
            if app_path:
                subprocess.Popen(["open", app_path])
                return True, f"Opened {os.path.basename(app_path)}"
            subprocess.Popen(["open", "-a", "Adobe Photoshop"])
            return True, "Requested macOS to open Adobe Photoshop"
        if system == "Windows":
            exe_path = find_photoshop_windows()
            if exe_path:
                subprocess.Popen([exe_path])
                return True, f"Launched Adobe Photoshop ({exe_path})"
            return (
                False,
                "Adobe Photoshop executable was not found in Program Files or App Paths.",
            )
        which_ps = shutil.which("photoshop")
        if which_ps:
            subprocess.Popen([which_ps])
            return True, f"Launched {which_ps}"
        return False, "Adobe Photoshop was not found on this Linux system."

    allowlist_mac = {
        "chrome": "Google Chrome",
        "google chrome": "Google Chrome",
        "safari": "Safari",
        "finder": "Finder",
        "notes": "Notes",
        "calculator": "Calculator",
        "terminal": "Terminal",
        "vscode": "Visual Studio Code",
        "visual studio code": "Visual Studio Code",
        "spotify": "Spotify",
        "spopify": "Spotify",
        "discord": "Discord",
        "slack": "Slack",
        "figma": "Figma",
        "notion": "Notion",
        "whatsapp": "WhatsApp",
        "zoom": "zoom.us",
    }
    allowlist_win = {
        "chrome": ["chrome.exe", r"C:\Program Files\Google\Chrome\Application\chrome.exe"],
        "google chrome": ["chrome.exe", r"C:\Program Files\Google\Chrome\Application\chrome.exe"],
        "edge": ["msedge.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"],
        "notepad": ["notepad.exe"],
        "calculator": ["calc.exe"],
        "paint": ["mspaint.exe"],
        "explorer": ["explorer.exe"],
        "vscode": ["code.exe", os.path.expandvars(r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe")],
        "spotify": [
            "Spotify.exe",
            os.path.expandvars(r"%APPDATA%\Spotify\Spotify.exe"),
            os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WindowsApps\Spotify.exe"),
        ],
        "spopify": [
            "Spotify.exe",
            os.path.expandvars(r"%APPDATA%\Spotify\Spotify.exe"),
            os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WindowsApps\Spotify.exe"),
        ],
        "discord": [
            os.path.expandvars(r"%LOCALAPPDATA%\Discord\Update.exe"),
        ],
        "slack": [
            os.path.expandvars(r"%LOCALAPPDATA%\slack\slack.exe"),
        ],
        "figma": [
            os.path.expandvars(r"%LOCALAPPDATA%\Figma\Figma.exe"),
        ],
        "notion": [
            os.path.expandvars(r"%LOCALAPPDATA%\Notion\Notion.exe"),
        ],
        "zoom": [
            os.path.expandvars(r"%APPDATA%\Zoom\bin\Zoom.exe"),
        ],
    }

    uri_fallbacks = {
        "spotify": "spotify:",
        "spopify": "spotify:",
        "discord": "discord://",
        "slack": "slack://",
        "figma": "figma://",
        "notion": "notion://",
        "whatsapp": "whatsapp://",
        "vscode": "vscode://",
        "calculator": "calculator:",
    }

    if system == "Darwin" and app_key in allowlist_mac:
        target = allowlist_mac[app_key]
        subprocess.Popen(["open", "-a", target])
        return True, f"Opened {target}"

    if system == "Windows" and app_key in allowlist_win:
        for candidate in allowlist_win[app_key]:
            resolved = shutil.which(candidate) or (candidate if os.path.exists(candidate) else None)
            if resolved:
                if app_key == "discord" and resolved.lower().endswith("update.exe"):
                    subprocess.Popen([resolved, "--processStart", "Discord.exe"])
                else:
                    subprocess.Popen([resolved])
                return True, f"Launched {os.path.basename(resolved)}"
        if app_key in uri_fallbacks:
            os.startfile(uri_fallbacks[app_key])  # type: ignore[attr-defined]
            return True, f"Opened {raw_name} via app protocol"
        return False, f"Could not find {raw_name} installed on this PC."

    if app_key in uri_fallbacks:
        if system == "Windows":
            os.startfile(uri_fallbacks[app_key])  # type: ignore[attr-defined]
            return True, f"Opened {raw_name}"
        if system == "Darwin":
            subprocess.Popen(["open", uri_fallbacks[app_key]])
            return True, f"Opened {raw_name}"

    return False, f"App '{raw_name}' is not in the safe launcher allowlist."


def run_photoshop_jsx(jsx_code: str) -> str:
    fd, path = tempfile.mkstemp(prefix="jarvis_menu_", suffix=".jsx")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(jsx_code)

    system = platform.system()
    if system == "Darwin":
        app_path = find_photoshop_macos()
        if app_path:
            subprocess.Popen(["open", "-a", app_path, path])
        else:
            subprocess.Popen(["open", "-a", "Adobe Photoshop", path])
        return f"Opened {path} in Adobe Photoshop (macOS)"
    elif system == "Windows":
        exe_path = find_photoshop_windows()
        if exe_path:
            subprocess.Popen([exe_path, path])
            return f"Opened {path} in Adobe Photoshop (Windows)"
        os.startfile(path)  # type: ignore[attr-defined]
        return f"Launched {path} for Adobe Photoshop (Windows)"
    else:
        return f"Saved JSX script to {path} (open via Photoshop > File > Scripts > Browse)"


def execute_command(payload: dict) -> dict:
    cmd = payload.get("cmd")
    try:
        if cmd == "move":
            x = int(payload.get("x", 0))
            y = int(payload.get("y", 0))
            pyautogui.moveTo(x, y, duration=0.25)
            return {"ok": True, "detail": f"Moved mouse to ({x}, {y})"}

        if cmd == "click":
            x = payload.get("x")
            y = payload.get("y")
            if x is not None and y is not None:
                pyautogui.click(int(x), int(y))
                return {"ok": True, "detail": f"Clicked at ({int(x)}, {int(y)})"}
            pyautogui.click()
            return {"ok": True, "detail": "Clicked at current cursor position"}

        if cmd == "double_click":
            x = payload.get("x")
            y = payload.get("y")
            if x is not None and y is not None:
                pyautogui.doubleClick(int(x), int(y))
                return {"ok": True, "detail": f"Double-clicked at ({int(x)}, {int(y)})"}
            pyautogui.doubleClick()
            return {"ok": True, "detail": "Double-clicked at current position"}

        if cmd == "right_click":
            x = payload.get("x")
            y = payload.get("y")
            if x is not None and y is not None:
                pyautogui.rightClick(int(x), int(y))
                return {"ok": True, "detail": f"Right-clicked at ({int(x)}, {int(y)})"}
            pyautogui.rightClick()
            return {"ok": True, "detail": "Right-clicked at current position"}

        if cmd == "scroll":
            amount = int(payload.get("amount", -300))
            pyautogui.scroll(amount)
            return {"ok": True, "detail": f"Scrolled {amount} clicks"}

        if cmd == "type":
            text = str(payload.get("text", ""))
            pyautogui.write(text, interval=0.02)
            return {"ok": True, "detail": f"Typed {len(text)} characters"}

        if cmd == "hotkey":
            keys = [str(k).lower() for k in payload.get("keys", []) if k]
            if not keys:
                return {"ok": False, "detail": "No keys provided"}
            pyautogui.hotkey(*keys)
            return {"ok": True, "detail": f"Pressed hotkey {'+'.join(keys)}"}

        if cmd == "open_app":
            app_name = str(payload.get("appName", "")).strip() or "photoshop"
            ok, detail = open_desktop_app(app_name)
            return {"ok": ok, "detail": detail}

        if cmd == "photoshop_jsx":
            jsx_code = str(payload.get("jsxCode", ""))
            if not jsx_code.strip():
                return {"ok": False, "detail": "Empty JSX script"}
            detail = run_photoshop_jsx(jsx_code)
            return {"ok": True, "detail": detail}

        return {"ok": False, "detail": f"Unknown command: {cmd}"}
    except Exception as exc:
        return {"ok": False, "detail": str(exc)}


async def handle_client(websocket):
    screen_w, screen_h = pyautogui.size()
    await websocket.send(
        json.dumps(
            {
                "type": "hello",
                "platform": platform.system(),
                "screenWidth": screen_w,
                "screenHeight": screen_h,
            }
        )
    )
    async for raw in websocket:
        try:
            data = json.loads(raw)
        except Exception:
            continue
        cmd_id = data.get("id")
        result = execute_command(data)
        await websocket.send(
            json.dumps(
                {
                    "type": "result",
                    "id": cmd_id,
                    "ok": result["ok"],
                    "detail": result["detail"],
                }
            )
        )


async def main():
    print("Jarvis Desktop Agent listening on ws://127.0.0.1:8765")
    print("Move mouse to top-left screen corner at any time to abort (PyAutoGUI failsafe).")
    async with websockets.serve(handle_client, "127.0.0.1", 8765):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
`;
