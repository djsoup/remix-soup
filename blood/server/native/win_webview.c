/* Blood Soup - Native Win32 + zero-DLL WebView2 desktop host (pure C11).
 *
 * Loads Microsoft Edge WebView2 Runtime's EmbeddedBrowserWebView.dll directly
 * via registry discovery (no WebView2Loader.dll beside blood-soup.exe), with
 * optional WebView2Loader.dll fallback in app dir / System32.
 */
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef _CRT_SECURE_NO_WARNINGS
#define _CRT_SECURE_NO_WARNINGS
#endif

#include <windows.h>
#include <objbase.h>
#include <shellapi.h>
#include <dwmapi.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

/* Event codes returned by blood_soup_win_pump(). */
#define BS_EV_NONE               0
#define BS_EV_CLOSE_REQUESTED    1
#define BS_EV_FULLSCREEN_CHANGED 2
#define BS_EV_WINDOW_CLOSED      3

/* Return codes from blood_soup_win_open(). */
#define BS_OK                    0
#define BS_ERR_INVALID_ARG      (-1)
#define BS_ERR_NO_RUNTIME       (-2)
#define BS_ERR_FAILED           (-3)

/* Theme modes passed to blood_soup_win_set_theme(). */
#define BS_THEME_SYSTEM          0
#define BS_THEME_LIGHT           1
#define BS_THEME_DARK            2

/* DWM attributes (define fallback values for older Windows SDK headers). */
#ifndef DWMWA_USE_IMMERSIVE_DARK_MODE
#define DWMWA_USE_IMMERSIVE_DARK_MODE 20
#endif
#ifndef DWMWA_CAPTION_COLOR
#define DWMWA_CAPTION_COLOR 35
#endif
#ifndef DWMWA_COLOR_DEFAULT
#define DWMWA_COLOR_DEFAULT 0xFFFFFFFFu
#endif
#ifndef MB_ERR_INVALID_CHARS
#define MB_ERR_INVALID_CHARS 0x00000008u
#endif

#if defined(_M_X64) || defined(__x86_64__)
#define BS_WV2_ARCH L"x64"
#elif defined(_M_ARM64) || defined(__aarch64__)
#define BS_WV2_ARCH L"arm64"
#else
#define BS_WV2_ARCH L"x86"
#endif

static const wchar_t *BS_WINDOW_CLASS = L"BloodSoupMainWindow";
static const wchar_t *BS_WV2_CLIENT_STATE =
    L"SOFTWARE\\Microsoft\\EdgeUpdate\\ClientState\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
static const wchar_t *BS_WV2_CLIENTS =
    L"SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";

/* Dark studio background matching Blood Soup theme (#0e0b0d). */
#define BS_BG_R 14
#define BS_BG_G 11
#define BS_BG_B 13

/* -------------------------------------------------------------------------
 * Minimal GA 1.0+ WebView2 C COM ABI (matches official WebView2.h IDL order)
 * ------------------------------------------------------------------------- */
typedef struct bs_event_token {
    int64_t value;
} bs_event_token;

typedef struct bs_cwv2_color {
    BYTE A;
    BYTE R;
    BYTE G;
    BYTE B;
} bs_cwv2_color;

_Static_assert(sizeof(bs_cwv2_color) == 4, "COREWEBVIEW2_COLOR must be 4 bytes");

typedef struct bs_env bs_env;
typedef struct bs_ctrl bs_ctrl;
typedef struct bs_ctrl2 bs_ctrl2;
typedef struct bs_wv2 bs_wv2;
typedef struct bs_settings bs_settings;
typedef struct bs_new_win_args bs_new_win_args;
typedef struct bs_env_handler bs_env_handler;
typedef struct bs_ctrl_handler bs_ctrl_handler;
typedef struct bs_new_win_handler bs_new_win_handler;
typedef struct bs_win_close_handler bs_win_close_handler;

typedef struct bs_env_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_env *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_env *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_env *This);
    HRESULT (STDMETHODCALLTYPE *CreateCoreWebView2Controller)(
        bs_env *This, HWND parent_window, bs_ctrl_handler *handler);
    void *CreateWebResourceResponse;
    void *get_BrowserVersionString;
    void *add_NewBrowserVersionAvailable;
    void *remove_NewBrowserVersionAvailable;
} bs_env_vtbl;

struct bs_env {
    const bs_env_vtbl *lpVtbl;
};

typedef struct bs_ctrl_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_ctrl *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_ctrl *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_ctrl *This);
    HRESULT (STDMETHODCALLTYPE *get_IsVisible)(bs_ctrl *This, BOOL *is_visible);
    HRESULT (STDMETHODCALLTYPE *put_IsVisible)(bs_ctrl *This, BOOL is_visible);
    HRESULT (STDMETHODCALLTYPE *get_Bounds)(bs_ctrl *This, RECT *bounds);
    HRESULT (STDMETHODCALLTYPE *put_Bounds)(bs_ctrl *This, RECT bounds);
    void *get_ZoomFactor;
    void *put_ZoomFactor;
    void *add_ZoomFactorChanged;
    void *remove_ZoomFactorChanged;
    void *SetBoundsAndZoomFactor;
    HRESULT (STDMETHODCALLTYPE *MoveFocus)(bs_ctrl *This, int32_t reason);
    void *add_MoveFocusRequested;
    void *remove_MoveFocusRequested;
    void *add_GotFocus;
    void *remove_GotFocus;
    void *add_LostFocus;
    void *remove_LostFocus;
    void *add_AcceleratorKeyPressed;
    void *remove_AcceleratorKeyPressed;
    void *get_ParentWindow;
    void *put_ParentWindow;
    HRESULT (STDMETHODCALLTYPE *NotifyParentWindowPositionChanged)(bs_ctrl *This);
    HRESULT (STDMETHODCALLTYPE *Close)(bs_ctrl *This);
    HRESULT (STDMETHODCALLTYPE *get_CoreWebView2)(bs_ctrl *This, bs_wv2 **webview);
} bs_ctrl_vtbl;

struct bs_ctrl {
    const bs_ctrl_vtbl *lpVtbl;
};

typedef struct bs_ctrl2_vtbl {
    bs_ctrl_vtbl base;
    HRESULT (STDMETHODCALLTYPE *get_DefaultBackgroundColor)(bs_ctrl2 *This, bs_cwv2_color *value);
    HRESULT (STDMETHODCALLTYPE *put_DefaultBackgroundColor)(bs_ctrl2 *This, bs_cwv2_color value);
} bs_ctrl2_vtbl;

struct bs_ctrl2 {
    const bs_ctrl2_vtbl *lpVtbl;
};

typedef struct bs_settings_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_settings *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_settings *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_settings *This);
    void *get_IsScriptEnabled;
    void *put_IsScriptEnabled;
    void *get_IsWebMessageEnabled;
    void *put_IsWebMessageEnabled;
    void *get_AreDefaultScriptDialogsEnabled;
    void *put_AreDefaultScriptDialogsEnabled;
    HRESULT (STDMETHODCALLTYPE *get_IsStatusBarEnabled)(bs_settings *This, BOOL *enabled);
    HRESULT (STDMETHODCALLTYPE *put_IsStatusBarEnabled)(bs_settings *This, BOOL enabled);
    void *get_AreDevToolsEnabled;
    void *put_AreDevToolsEnabled;
    void *get_AreDefaultContextMenusEnabled;
    void *put_AreDefaultContextMenusEnabled;
    void *get_AreHostObjectsAllowed;
    void *put_AreHostObjectsAllowed;
    HRESULT (STDMETHODCALLTYPE *get_IsZoomControlEnabled)(bs_settings *This, BOOL *enabled);
    HRESULT (STDMETHODCALLTYPE *put_IsZoomControlEnabled)(bs_settings *This, BOOL enabled);
    void *get_IsBuiltInErrorPageEnabled;
    void *put_IsBuiltInErrorPageEnabled;
} bs_settings_vtbl;

struct bs_settings {
    const bs_settings_vtbl *lpVtbl;
};

typedef struct bs_new_win_args_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_new_win_args *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_new_win_args *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_new_win_args *This);
    HRESULT (STDMETHODCALLTYPE *get_Uri)(bs_new_win_args *This, LPWSTR *uri);
    void *put_NewWindow;
    void *get_NewWindow;
    HRESULT (STDMETHODCALLTYPE *put_Handled)(bs_new_win_args *This, BOOL handled);
    void *get_Handled;
    void *get_IsUserInitiated;
    void *GetDeferral;
    void *get_WindowFeatures;
} bs_new_win_args_vtbl;

struct bs_new_win_args {
    const bs_new_win_args_vtbl *lpVtbl;
};

typedef struct bs_wv2_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_wv2 *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_wv2 *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_wv2 *This);
    HRESULT (STDMETHODCALLTYPE *get_Settings)(bs_wv2 *This, bs_settings **settings);
    HRESULT (STDMETHODCALLTYPE *get_Source)(bs_wv2 *This, LPWSTR *uri);
    HRESULT (STDMETHODCALLTYPE *Navigate)(bs_wv2 *This, LPCWSTR uri);
    void *slot_06_to_43[38];
    HRESULT (STDMETHODCALLTYPE *add_NewWindowRequested)(
        bs_wv2 *This, bs_new_win_handler *handler, bs_event_token *token);
    void *slot_45_to_58[14];
    HRESULT (STDMETHODCALLTYPE *add_WindowCloseRequested)(
        bs_wv2 *This, bs_win_close_handler *handler, bs_event_token *token);
    HRESULT (STDMETHODCALLTYPE *remove_WindowCloseRequested)(bs_wv2 *This, bs_event_token token);
} bs_wv2_vtbl;

struct bs_wv2 {
    const bs_wv2_vtbl *lpVtbl;
};

typedef struct bs_env_handler_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_env_handler *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_env_handler *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_env_handler *This);
    HRESULT (STDMETHODCALLTYPE *Invoke)(bs_env_handler *This, HRESULT result, bs_env *env);
} bs_env_handler_vtbl;

struct bs_env_handler {
    const bs_env_handler_vtbl *lpVtbl;
};

typedef struct bs_ctrl_handler_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_ctrl_handler *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_ctrl_handler *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_ctrl_handler *This);
    HRESULT (STDMETHODCALLTYPE *Invoke)(bs_ctrl_handler *This, HRESULT result, bs_ctrl *ctrl);
} bs_ctrl_handler_vtbl;

struct bs_ctrl_handler {
    const bs_ctrl_handler_vtbl *lpVtbl;
};

typedef struct bs_new_win_handler_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_new_win_handler *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_new_win_handler *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_new_win_handler *This);
    HRESULT (STDMETHODCALLTYPE *Invoke)(
        bs_new_win_handler *This, bs_wv2 *sender, bs_new_win_args *args);
} bs_new_win_handler_vtbl;

struct bs_new_win_handler {
    const bs_new_win_handler_vtbl *lpVtbl;
};

typedef struct bs_win_close_handler_vtbl {
    HRESULT (STDMETHODCALLTYPE *QueryInterface)(bs_win_close_handler *This, REFIID riid, void **ppv);
    ULONG   (STDMETHODCALLTYPE *AddRef)(bs_win_close_handler *This);
    ULONG   (STDMETHODCALLTYPE *Release)(bs_win_close_handler *This);
    HRESULT (STDMETHODCALLTYPE *Invoke)(
        bs_win_close_handler *This, bs_wv2 *sender, IUnknown *args);
} bs_win_close_handler_vtbl;

struct bs_win_close_handler {
    const bs_win_close_handler_vtbl *lpVtbl;
};

_Static_assert(offsetof(bs_env_vtbl, CreateCoreWebView2Controller) == 3 * sizeof(void *), "env slot 3");
_Static_assert(offsetof(bs_ctrl_vtbl, get_IsVisible) == 3 * sizeof(void *), "ctrl slot 3");
_Static_assert(offsetof(bs_ctrl_vtbl, put_Bounds) == 6 * sizeof(void *), "ctrl slot 6");
_Static_assert(offsetof(bs_ctrl_vtbl, MoveFocus) == 12 * sizeof(void *), "ctrl slot 12");
_Static_assert(offsetof(bs_ctrl_vtbl, NotifyParentWindowPositionChanged) == 23 * sizeof(void *), "ctrl slot 23");
_Static_assert(offsetof(bs_ctrl_vtbl, Close) == 24 * sizeof(void *), "ctrl slot 24");
_Static_assert(offsetof(bs_ctrl_vtbl, get_CoreWebView2) == 25 * sizeof(void *), "ctrl slot 25");
_Static_assert(offsetof(bs_ctrl2_vtbl, put_DefaultBackgroundColor) == 27 * sizeof(void *), "ctrl2 slot 27");
_Static_assert(offsetof(bs_settings_vtbl, put_IsStatusBarEnabled) == 10 * sizeof(void *), "settings slot 10");
_Static_assert(offsetof(bs_settings_vtbl, put_IsZoomControlEnabled) == 18 * sizeof(void *), "settings slot 18");
_Static_assert(offsetof(bs_new_win_args_vtbl, get_Uri) == 3 * sizeof(void *), "new_win_args slot 3");
_Static_assert(offsetof(bs_new_win_args_vtbl, put_Handled) == 6 * sizeof(void *), "new_win_args slot 6");
_Static_assert(offsetof(bs_wv2_vtbl, get_Settings) == 3 * sizeof(void *), "wv2 slot 3");
_Static_assert(offsetof(bs_wv2_vtbl, Navigate) == 5 * sizeof(void *), "wv2 slot 5");
_Static_assert(offsetof(bs_wv2_vtbl, add_NewWindowRequested) == 44 * sizeof(void *), "wv2 slot 44");
_Static_assert(offsetof(bs_wv2_vtbl, add_WindowCloseRequested) == 59 * sizeof(void *), "wv2 slot 59");

static const GUID BS_IID_IUnknown =
    { 0x00000000u, 0x0000u, 0x0000u, { 0xC0u, 0x00u, 0x00u, 0x00u, 0x00u, 0x00u, 0x00u, 0x46u } };
static const GUID BS_IID_ICoreWebView2Controller2 =
    { 0xC979903Eu, 0xD4CAu, 0x4228u, { 0x92u, 0xEBu, 0x47u, 0xEEu, 0x3Fu, 0xA9u, 0x6Eu, 0xABu } };
static const GUID BS_IID_EnvCompleted =
    { 0x4E8A3389u, 0xC9D8u, 0x4BD2u, { 0xB6u, 0xB5u, 0x12u, 0x4Fu, 0xEEu, 0x6Cu, 0xC1u, 0x4Du } };
static const GUID BS_IID_CtrlCompleted =
    { 0x6C4819F3u, 0xC9B7u, 0x4260u, { 0x81u, 0x27u, 0xC9u, 0xF5u, 0xBDu, 0xE7u, 0xF6u, 0x8Cu } };
static const GUID BS_IID_NewWindowRequested =
    { 0xD4C185FEu, 0xC81Cu, 0x4989u, { 0x97u, 0xAFu, 0x2Du, 0x3Fu, 0xA7u, 0xABu, 0x56u, 0x51u } };
static const GUID BS_IID_WindowCloseRequested =
    { 0x5C19E9E0u, 0x092Fu, 0x486Bu, { 0xAFu, 0xFAu, 0xCAu, 0x82u, 0x31u, 0x91u, 0x30u, 0x39u } };

typedef HRESULT (STDMETHODCALLTYPE *CreateEnvInternalFn)(
    bool, int32_t, PCWSTR, IUnknown *, bs_env_handler *);
typedef HRESULT (STDMETHODCALLTYPE *CreateEnvWithOptionsFn)(
    PCWSTR, PCWSTR, IUnknown *, bs_env_handler *);

/* -------------------------------------------------------------------------
 * Global single-window state (owned strictly by main STA UI thread)
 * ------------------------------------------------------------------------- */
#define BS_EV_QUEUE_CAP 32u

static HWND g_hwnd = NULL;
static HBRUSH g_bg_brush = NULL;
static HMODULE g_wv2_dll = NULL;
static bool g_com_inited = false;
static bool g_class_registered = false;

static bs_env *g_env = NULL;
static bs_ctrl *g_controller = NULL;
static bs_wv2 *g_webview = NULL;

static wchar_t *g_url_w = NULL;
static wchar_t *g_data_dir_w = NULL;
static wchar_t *g_title_w = NULL;

static int32_t g_app_ready = 0;
static int32_t g_force_close = 0;
static int32_t g_is_fullscreen = 0;
static int32_t g_theme_mode = BS_THEME_DARK;
static int32_t g_init_failed = 0;

static LONG_PTR g_saved_style = 0;
static WINDOWPLACEMENT g_saved_placement;

static int32_t g_ev_queue[BS_EV_QUEUE_CAP];
static uint32_t g_ev_head = 0u;
static uint32_t g_ev_tail = 0u;

static void push_event(int32_t ev) {
    uint32_t next = (g_ev_tail + 1u) % BS_EV_QUEUE_CAP;
    if (next == g_ev_head) {
        return;
    }
    g_ev_queue[g_ev_tail] = ev;
    g_ev_tail = next;
}

static int32_t pop_event(void) {
    if (g_ev_head == g_ev_tail) {
        return BS_EV_NONE;
    }
    int32_t ev = g_ev_queue[g_ev_head];
    g_ev_head = (g_ev_head + 1u) % BS_EV_QUEUE_CAP;
    return ev;
}

static bool guid_eq(REFIID a, const GUID *b) {
    return a && b && memcmp(a, b, sizeof(GUID)) == 0;
}

static wchar_t *utf8_to_wide(const uint8_t *ptr, uint64_t len) {
    if (len > 65536u) {
        return NULL;
    }
    if (len == 0u) {
        wchar_t *empty = (wchar_t *)malloc(sizeof(wchar_t));
        if (empty) {
            empty[0] = L'\0';
        }
        return empty;
    }
    if (!ptr) {
        return NULL;
    }
    int needed = MultiByteToWideChar(
        CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)ptr, (int)len, NULL, 0);
    if (needed <= 0) {
        return NULL;
    }
    wchar_t *out = (wchar_t *)malloc(((size_t)needed + 1u) * sizeof(wchar_t));
    if (!out) {
        return NULL;
    }
    int wrote = MultiByteToWideChar(
        CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)ptr, (int)len, out, needed);
    if (wrote <= 0) {
        free(out);
        return NULL;
    }
    out[wrote] = L'\0';
    return out;
}

static bool file_exists_w(const wchar_t *path) {
    if (!path || !path[0]) {
        return false;
    }
    DWORD attrs = GetFileAttributesW(path);
    return attrs != INVALID_FILE_ATTRIBUTES && !(attrs & FILE_ATTRIBUTE_DIRECTORY);
}

static bool reg_read_string(
    HKEY root, const wchar_t *subkey, const wchar_t *value_name, wchar_t *out, size_t out_cap
) {
    HKEY hkey = NULL;
    LONG rc = RegOpenKeyExW(root, subkey, 0, KEY_READ | KEY_WOW64_32KEY, &hkey);
    if (rc != ERROR_SUCCESS) {
        rc = RegOpenKeyExW(root, subkey, 0, KEY_READ, &hkey);
    }
    if (rc != ERROR_SUCCESS) {
        return false;
    }
    DWORD type = 0;
    DWORD cb = (DWORD)((out_cap - 1u) * sizeof(wchar_t));
    rc = RegQueryValueExW(hkey, value_name, NULL, &type, (LPBYTE)out, &cb);
    RegCloseKey(hkey);
    if (rc != ERROR_SUCCESS || (type != REG_SZ && type != REG_EXPAND_SZ)) {
        return false;
    }
    out[(out_cap - 1u)] = L'\0';
    return out[0] != L'\0';
}

static bool build_ebwebview_dll_path(const wchar_t *base_dir, wchar_t *out, size_t out_cap) {
    size_t len = wcslen(base_dir);
    if (len == 0u || len + 64u >= out_cap) {
        return false;
    }
    wcsncpy(out, base_dir, out_cap - 1u);
    out[out_cap - 1u] = L'\0';
    if (out[len - 1u] != L'\\' && out[len - 1u] != L'/') {
        wcsncat(out, L"\\", out_cap - wcslen(out) - 1u);
    }
    wcsncat(out, L"EBWebView\\" BS_WV2_ARCH L"\\EmbeddedBrowserWebView.dll", out_cap - wcslen(out) - 1u);
    return file_exists_w(out);
}

static bool try_client_state_reg(HKEY root, wchar_t *out, size_t out_cap) {
    wchar_t base_dir[MAX_PATH * 2];
    if (!reg_read_string(root, BS_WV2_CLIENT_STATE, L"EBWebView", base_dir, MAX_PATH * 2)) {
        return false;
    }
    return build_ebwebview_dll_path(base_dir, out, out_cap);
}

static bool try_clients_pv_reg(HKEY root, wchar_t *out, size_t out_cap) {
    wchar_t pv[128];
    if (!reg_read_string(root, BS_WV2_CLIENTS, L"pv", pv, 128)) {
        return false;
    }
    const wchar_t *env_names[2] = { L"ProgramFiles(x86)", L"LOCALAPPDATA" };
    for (int i = 0; i < 2; i++) {
        wchar_t env_root[MAX_PATH];
        DWORD n = GetEnvironmentVariableW(env_names[i], env_root, MAX_PATH);
        if (n == 0u || n >= MAX_PATH) {
            continue;
        }
        wchar_t cand_dir[MAX_PATH * 2];
        int written = _snwprintf(
            cand_dir, MAX_PATH * 2, L"%s\\Microsoft\\EdgeWebView\\Application\\%s", env_root, pv);
        if (written > 0 && (size_t)written < MAX_PATH * 2) {
            if (build_ebwebview_dll_path(cand_dir, out, out_cap)) {
                return true;
            }
        }
    }
    return false;
}

static bool find_webview2_dll(wchar_t *out, size_t out_cap) {
    if (try_client_state_reg(HKEY_LOCAL_MACHINE, out, out_cap)) return true;
    if (try_client_state_reg(HKEY_CURRENT_USER, out, out_cap)) return true;
    if (try_clients_pv_reg(HKEY_LOCAL_MACHINE, out, out_cap)) return true;
    if (try_clients_pv_reg(HKEY_CURRENT_USER, out, out_cap)) return true;
    return false;
}

static bool system_prefers_dark(void) {
    HKEY hkey = NULL;
    if (RegOpenKeyExW(
            HKEY_CURRENT_USER,
            L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
            0, KEY_READ, &hkey) != ERROR_SUCCESS) {
        return true;
    }
    DWORD val = 0;
    DWORD cb = sizeof(val);
    DWORD type = 0;
    LONG rc = RegQueryValueExW(hkey, L"AppsUseLightTheme", NULL, &type, (LPBYTE)&val, &cb);
    RegCloseKey(hkey);
    if (rc != ERROR_SUCCESS || type != REG_DWORD) {
        return true;
    }
    return val == 0u;
}

static void apply_window_theme(HWND hwnd, int32_t mode) {
    if (!hwnd) {
        return;
    }
    BOOL dark = TRUE;
    if (mode == BS_THEME_LIGHT) {
        dark = FALSE;
    } else if (mode == BS_THEME_SYSTEM) {
        dark = system_prefers_dark() ? TRUE : FALSE;
    }
    if (FAILED(DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof(dark)))) {
        (void)DwmSetWindowAttribute(hwnd, 19, &dark, sizeof(dark));
    }
    COLORREF caption = dark ? RGB(BS_BG_R, BS_BG_G, BS_BG_B) : DWMWA_COLOR_DEFAULT;
    (void)DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR, &caption, sizeof(caption));
}

static void sync_controller_bounds(void) {
    if (!g_hwnd || !g_controller) {
        return;
    }
    RECT rc;
    if (GetClientRect(g_hwnd, &rc)) {
        (void)g_controller->lpVtbl->put_Bounds(g_controller, rc);
    }
}

static void release_webview_objects(void) {
    if (g_webview) {
        g_webview->lpVtbl->Release(g_webview);
        g_webview = NULL;
    }
    if (g_controller) {
        (void)g_controller->lpVtbl->Close(g_controller);
        g_controller->lpVtbl->Release(g_controller);
        g_controller = NULL;
    }
    if (g_env) {
        g_env->lpVtbl->Release(g_env);
        g_env = NULL;
    }
}

static bool is_http_or_https_w(const wchar_t *uri) {
    if (!uri) {
        return false;
    }
    return _wcsnicmp(uri, L"http://", 7) == 0 || _wcsnicmp(uri, L"https://", 8) == 0;
}

/* -------------------------------------------------------------------------
 * Static COM callback handlers
 * ------------------------------------------------------------------------- */
static ULONG STDMETHODCALLTYPE static_addref(void *This) {
    (void)This;
    return 1u;
}

static ULONG STDMETHODCALLTYPE static_release(void *This) {
    (void)This;
    return 1u;
}

static HRESULT STDMETHODCALLTYPE new_win_qi(bs_new_win_handler *This, REFIID riid, void **ppv) {
    if (!ppv) return E_POINTER;
    if (guid_eq(riid, &BS_IID_IUnknown) || guid_eq(riid, &BS_IID_NewWindowRequested)) {
        *ppv = This;
        return S_OK;
    }
    *ppv = NULL;
    return E_NOINTERFACE;
}

static HRESULT STDMETHODCALLTYPE new_win_invoke(
    bs_new_win_handler *This, bs_wv2 *sender, bs_new_win_args *args
) {
    (void)This;
    (void)sender;
    if (!args) {
        return S_OK;
    }
    LPWSTR uri = NULL;
    if (SUCCEEDED(args->lpVtbl->get_Uri(args, &uri)) && uri) {
        if (is_http_or_https_w(uri)) {
            (void)ShellExecuteW(NULL, L"open", uri, NULL, NULL, SW_SHOWNORMAL);
        }
        CoTaskMemFree(uri);
    }
    (void)args->lpVtbl->put_Handled(args, TRUE);
    return S_OK;
}

static const bs_new_win_handler_vtbl g_new_win_vtbl = {
    new_win_qi,
    (ULONG (STDMETHODCALLTYPE *)(bs_new_win_handler *))static_addref,
    (ULONG (STDMETHODCALLTYPE *)(bs_new_win_handler *))static_release,
    new_win_invoke
};
static bs_new_win_handler g_new_win_handler = { &g_new_win_vtbl };

static HRESULT STDMETHODCALLTYPE win_close_qi(bs_win_close_handler *This, REFIID riid, void **ppv) {
    if (!ppv) return E_POINTER;
    if (guid_eq(riid, &BS_IID_IUnknown) || guid_eq(riid, &BS_IID_WindowCloseRequested)) {
        *ppv = This;
        return S_OK;
    }
    *ppv = NULL;
    return E_NOINTERFACE;
}

static HRESULT STDMETHODCALLTYPE win_close_invoke(
    bs_win_close_handler *This, bs_wv2 *sender, IUnknown *args
) {
    (void)This;
    (void)sender;
    (void)args;
    g_force_close = 1;
    if (g_hwnd) {
        DestroyWindow(g_hwnd);
    }
    return S_OK;
}

static const bs_win_close_handler_vtbl g_win_close_vtbl = {
    win_close_qi,
    (ULONG (STDMETHODCALLTYPE *)(bs_win_close_handler *))static_addref,
    (ULONG (STDMETHODCALLTYPE *)(bs_win_close_handler *))static_release,
    win_close_invoke
};
static bs_win_close_handler g_win_close_handler = { &g_win_close_vtbl };

static HRESULT STDMETHODCALLTYPE ctrl_qi(bs_ctrl_handler *This, REFIID riid, void **ppv) {
    if (!ppv) return E_POINTER;
    if (guid_eq(riid, &BS_IID_IUnknown) || guid_eq(riid, &BS_IID_CtrlCompleted)) {
        *ppv = This;
        return S_OK;
    }
    *ppv = NULL;
    return E_NOINTERFACE;
}

static HRESULT STDMETHODCALLTYPE ctrl_invoke(
    bs_ctrl_handler *This, HRESULT result, bs_ctrl *ctrl
) {
    (void)This;
    if (FAILED(result) || !ctrl || !g_hwnd) {
        g_init_failed = 1;
        if (g_hwnd) {
            DestroyWindow(g_hwnd);
        }
        return S_OK;
    }

    ctrl->lpVtbl->AddRef(ctrl);
    g_controller = ctrl;

    /* Set dark default background color (#0e0b0d) to avoid white flash on startup. */
    bs_ctrl2 *ctrl2 = NULL;
    if (SUCCEEDED(ctrl->lpVtbl->QueryInterface(ctrl, &BS_IID_ICoreWebView2Controller2, (void **)&ctrl2)) && ctrl2) {
        bs_cwv2_color bg = { 255, BS_BG_R, BS_BG_G, BS_BG_B };
        (void)ctrl2->lpVtbl->put_DefaultBackgroundColor(ctrl2, bg);
        ctrl2->lpVtbl->base.Release((bs_ctrl *)ctrl2);
    }

    bs_wv2 *wv2 = NULL;
    if (SUCCEEDED(ctrl->lpVtbl->get_CoreWebView2(ctrl, &wv2)) && wv2) {
        g_webview = wv2;

        bs_settings *settings = NULL;
        if (SUCCEEDED(wv2->lpVtbl->get_Settings(wv2, &settings)) && settings) {
            (void)settings->lpVtbl->put_IsStatusBarEnabled(settings, FALSE);
            (void)settings->lpVtbl->put_IsZoomControlEnabled(settings, FALSE);
            settings->lpVtbl->Release(settings);
        }

        bs_event_token tok = { 0 };
        (void)wv2->lpVtbl->add_NewWindowRequested(wv2, &g_new_win_handler, &tok);
        (void)wv2->lpVtbl->add_WindowCloseRequested(wv2, &g_win_close_handler, &tok);

        if (g_url_w && g_url_w[0]) {
            (void)wv2->lpVtbl->Navigate(wv2, g_url_w);
        }
    }

    sync_controller_bounds();
    (void)ctrl->lpVtbl->put_IsVisible(ctrl, TRUE);
    (void)ctrl->lpVtbl->MoveFocus(ctrl, 0);
    return S_OK;
}

static const bs_ctrl_handler_vtbl g_ctrl_vtbl = {
    ctrl_qi,
    (ULONG (STDMETHODCALLTYPE *)(bs_ctrl_handler *))static_addref,
    (ULONG (STDMETHODCALLTYPE *)(bs_ctrl_handler *))static_release,
    ctrl_invoke
};
static bs_ctrl_handler g_ctrl_handler = { &g_ctrl_vtbl };

static HRESULT STDMETHODCALLTYPE env_qi(bs_env_handler *This, REFIID riid, void **ppv) {
    if (!ppv) return E_POINTER;
    if (guid_eq(riid, &BS_IID_IUnknown) || guid_eq(riid, &BS_IID_EnvCompleted)) {
        *ppv = This;
        return S_OK;
    }
    *ppv = NULL;
    return E_NOINTERFACE;
}

static HRESULT STDMETHODCALLTYPE env_invoke(
    bs_env_handler *This, HRESULT result, bs_env *env
) {
    (void)This;
    if (FAILED(result) || !env || !g_hwnd) {
        g_init_failed = 1;
        if (g_hwnd) {
            DestroyWindow(g_hwnd);
        }
        return S_OK;
    }
    env->lpVtbl->AddRef(env);
    g_env = env;
    HRESULT hr = env->lpVtbl->CreateCoreWebView2Controller(env, g_hwnd, &g_ctrl_handler);
    if (FAILED(hr)) {
        g_init_failed = 1;
        if (g_hwnd) {
            DestroyWindow(g_hwnd);
        }
    }
    return S_OK;
}

static const bs_env_handler_vtbl g_env_vtbl = {
    env_qi,
    (ULONG (STDMETHODCALLTYPE *)(bs_env_handler *))static_addref,
    (ULONG (STDMETHODCALLTYPE *)(bs_env_handler *))static_release,
    env_invoke
};
static bs_env_handler g_env_handler = { &g_env_vtbl };

/* -------------------------------------------------------------------------
 * Win32 Window Procedure
 * ------------------------------------------------------------------------- */
static LRESULT CALLBACK bs_wndproc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
    case WM_SIZE:
        if (g_controller) {
            if (wp == SIZE_MINIMIZED) {
                (void)g_controller->lpVtbl->put_IsVisible(g_controller, FALSE);
            } else {
                sync_controller_bounds();
                (void)g_controller->lpVtbl->put_IsVisible(g_controller, TRUE);
            }
        }
        return 0;
    case WM_MOVE:
    case WM_MOVING:
        if (g_controller) {
            (void)g_controller->lpVtbl->NotifyParentWindowPositionChanged(g_controller);
        }
        break;
    case WM_SETFOCUS:
        if (g_controller) {
            (void)g_controller->lpVtbl->MoveFocus(g_controller, 0);
        }
        return 0;
    case WM_GETMINMAXINFO: {
        MINMAXINFO *mmi = (MINMAXINFO *)lp;
        mmi->ptMinTrackSize.x = 960;
        mmi->ptMinTrackSize.y = 600;
        return 0;
    }
    case WM_SETTINGCHANGE:
        if (g_theme_mode == BS_THEME_SYSTEM) {
            apply_window_theme(hwnd, BS_THEME_SYSTEM);
        }
        break;
    case WM_CLOSE:
        if (g_app_ready && !g_force_close) {
            push_event(BS_EV_CLOSE_REQUESTED);
            return 0;
        }
        DestroyWindow(hwnd);
        return 0;
    case WM_DESTROY:
        release_webview_objects();
        g_hwnd = NULL;
        push_event(BS_EV_WINDOW_CLOSED);
        PostQuitMessage(0);
        return 0;
    default:
        break;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

/* -------------------------------------------------------------------------
 * Exported C ABI called from Blood (`extern service WinWebView`)
 * ------------------------------------------------------------------------- */
void blood_soup_win_destroy(void);

int32_t blood_soup_win_available(void) {
    HMODULE loader = LoadLibraryExW(
        L"WebView2Loader.dll", NULL,
        LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (loader) {
        FreeLibrary(loader);
        return 1;
    }
    wchar_t dll_path[MAX_PATH * 2];
    return find_webview2_dll(dll_path, MAX_PATH * 2) ? 1 : 0;
}

int32_t blood_soup_win_open(
    const uint8_t *url, uint64_t url_len,
    const uint8_t *user_data_dir, uint64_t dir_len,
    const uint8_t *title, uint64_t title_len,
    int32_t width, int32_t height
) {
    if (g_hwnd) {
        return BS_ERR_FAILED;
    }
    g_ev_head = 0u;
    g_ev_tail = 0u;
    g_app_ready = 0;
    g_force_close = 0;
    g_is_fullscreen = 0;
    g_init_failed = 0;

    g_url_w = utf8_to_wide(url, url_len);
    g_data_dir_w = utf8_to_wide(user_data_dir, dir_len);
    g_title_w = utf8_to_wide(title, title_len);
    if (!g_url_w || !g_data_dir_w || !g_title_w) {
        blood_soup_win_destroy();
        return BS_ERR_INVALID_ARG;
    }

    /* Check WebView2 availability before creating a visible window. */
    HMODULE loader = NULL;
    CreateEnvWithOptionsFn fn_loader = NULL;
    CreateEnvInternalFn fn_internal = NULL;

    wchar_t dll_path[MAX_PATH * 2];
    if (find_webview2_dll(dll_path, MAX_PATH * 2)) {
        g_wv2_dll = LoadLibraryW(dll_path);
        if (g_wv2_dll) {
            fn_internal = (CreateEnvInternalFn)(void *)GetProcAddress(
                g_wv2_dll, "CreateWebViewEnvironmentWithOptionsInternal");
        }
    }
    if (!fn_internal) {
        loader = LoadLibraryExW(
            L"WebView2Loader.dll", NULL,
            LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
        if (loader) {
            fn_loader = (CreateEnvWithOptionsFn)(void *)GetProcAddress(
                loader, "CreateCoreWebView2EnvironmentWithOptions");
        }
    }
    if (!fn_internal && !fn_loader) {
        if (loader) FreeLibrary(loader);
        blood_soup_win_destroy();
        return BS_ERR_NO_RUNTIME;
    }

    HRESULT com_hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (com_hr == S_OK || com_hr == S_FALSE) {
        g_com_inited = true;
    } else if (com_hr == RPC_E_CHANGED_MODE) {
        if (loader) FreeLibrary(loader);
        blood_soup_win_destroy();
        return BS_ERR_FAILED;
    }

    HINSTANCE hinst = GetModuleHandleW(NULL);
    g_bg_brush = CreateSolidBrush(RGB(BS_BG_R, BS_BG_G, BS_BG_B));

    if (!g_class_registered) {
        HICON big_icon = (HICON)LoadImageW(
            hinst, MAKEINTRESOURCEW(1), IMAGE_ICON,
            GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON), LR_DEFAULTCOLOR);
        HICON small_icon = (HICON)LoadImageW(
            hinst, MAKEINTRESOURCEW(1), IMAGE_ICON,
            GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_DEFAULTCOLOR);
        if (!big_icon) big_icon = LoadIconW(NULL, IDI_APPLICATION);
        if (!small_icon) small_icon = LoadIconW(NULL, IDI_APPLICATION);

        WNDCLASSEXW wc;
        memset(&wc, 0, sizeof(wc));
        wc.cbSize = sizeof(wc);
        wc.lpfnWndProc = bs_wndproc;
        wc.hInstance = hinst;
        wc.hIcon = big_icon;
        wc.hIconSm = small_icon;
        wc.hCursor = LoadCursorW(NULL, IDC_ARROW);
        wc.hbrBackground = g_bg_brush;
        wc.lpszClassName = BS_WINDOW_CLASS;
        if (!RegisterClassExW(&wc) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) {
            if (loader) FreeLibrary(loader);
            blood_soup_win_destroy();
            return BS_ERR_FAILED;
        }
        g_class_registered = true;
    }

    RECT work = { 0, 0, 1920, 1080 };
    (void)SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0);
    int32_t max_w = (int32_t)(work.right - work.left);
    int32_t max_h = (int32_t)(work.bottom - work.top);
    int32_t win_w = width > 0 ? width : 1520;
    int32_t win_h = height > 0 ? height : 940;
    if (max_w > 0 && win_w > max_w) win_w = max_w;
    if (max_h > 0 && win_h > max_h) win_h = max_h;
    int32_t pos_x = (int32_t)work.left + (max_w - win_w) / 2;
    int32_t pos_y = (int32_t)work.top + (max_h - win_h) / 2;

    g_hwnd = CreateWindowExW(
        0, BS_WINDOW_CLASS, g_title_w, WS_OVERLAPPEDWINDOW,
        pos_x, pos_y, win_w, win_h, NULL, NULL, hinst, NULL);
    if (!g_hwnd) {
        if (loader) FreeLibrary(loader);
        blood_soup_win_destroy();
        return BS_ERR_FAILED;
    }

    apply_window_theme(g_hwnd, g_theme_mode);
    ShowWindow(g_hwnd, SW_SHOW);
    UpdateWindow(g_hwnd);

    HRESULT hr = E_FAIL;
    if (fn_internal) {
        hr = fn_internal(true, 0 /* installed */, g_data_dir_w, NULL, &g_env_handler);
    } else if (fn_loader) {
        hr = fn_loader(NULL, g_data_dir_w, NULL, &g_env_handler);
    }
    if (FAILED(hr) || g_init_failed) {
        blood_soup_win_destroy();
        return BS_ERR_FAILED;
    }
    return BS_OK;
}

int32_t blood_soup_win_pump(uint32_t timeout_ms) {
    int32_t ev = pop_event();
    if (ev != BS_EV_NONE) {
        return ev;
    }

    MSG msg;
    while (PeekMessageW(&msg, NULL, 0, 0, PM_REMOVE)) {
        if (msg.message == WM_QUIT) {
            return BS_EV_WINDOW_CLOSED;
        }
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    ev = pop_event();
    if (ev != BS_EV_NONE) {
        return ev;
    }

    if (g_hwnd && timeout_ms > 0u) {
        (void)MsgWaitForMultipleObjectsEx(0, NULL, timeout_ms, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
        while (PeekMessageW(&msg, NULL, 0, 0, PM_REMOVE)) {
            if (msg.message == WM_QUIT) {
                return BS_EV_WINDOW_CLOSED;
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        ev = pop_event();
        if (ev != BS_EV_NONE) {
            return ev;
        }
    }

    return g_hwnd ? BS_EV_NONE : BS_EV_WINDOW_CLOSED;
}

void blood_soup_win_set_app_ready(int32_t ready) {
    g_app_ready = ready ? 1 : 0;
}

void blood_soup_win_set_theme(int32_t mode) {
    g_theme_mode = mode;
    if (g_hwnd) {
        apply_window_theme(g_hwnd, mode);
    }
}

void blood_soup_win_minimize(void) {
    if (g_hwnd) {
        ShowWindow(g_hwnd, SW_MINIMIZE);
    }
}

int32_t blood_soup_win_set_fullscreen(int32_t enabled) {
    int32_t want = enabled ? 1 : 0;
    if (!g_hwnd) {
        g_is_fullscreen = 0;
        return 0;
    }
    if (want == g_is_fullscreen) {
        return g_is_fullscreen;
    }
    if (want) {
        g_saved_style = GetWindowLongPtrW(g_hwnd, GWL_STYLE);
        memset(&g_saved_placement, 0, sizeof(g_saved_placement));
        g_saved_placement.length = sizeof(g_saved_placement);
        if (!GetWindowPlacement(g_hwnd, &g_saved_placement)) {
            return g_is_fullscreen;
        }
        MONITORINFO mi;
        memset(&mi, 0, sizeof(mi));
        mi.cbSize = sizeof(mi);
        HMONITOR mon = MonitorFromWindow(g_hwnd, MONITOR_DEFAULTTOPRIMARY);
        if (!GetMonitorInfoW(mon, &mi)) {
            return g_is_fullscreen;
        }
        SetWindowLongPtrW(g_hwnd, GWL_STYLE, g_saved_style & ~(LONG_PTR)WS_OVERLAPPEDWINDOW);
        SetWindowPos(
            g_hwnd, HWND_TOP,
            mi.rcMonitor.left, mi.rcMonitor.top,
            mi.rcMonitor.right - mi.rcMonitor.left,
            mi.rcMonitor.bottom - mi.rcMonitor.top,
            SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
        g_is_fullscreen = 1;
    } else {
        SetWindowLongPtrW(g_hwnd, GWL_STYLE, g_saved_style);
        SetWindowPlacement(g_hwnd, &g_saved_placement);
        SetWindowPos(
            g_hwnd, NULL, 0, 0, 0, 0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
        g_is_fullscreen = 0;
    }
    sync_controller_bounds();
    push_event(BS_EV_FULLSCREEN_CHANGED);
    return g_is_fullscreen;
}

int32_t blood_soup_win_is_fullscreen(void) {
    return g_is_fullscreen;
}

void blood_soup_win_close(void) {
    g_force_close = 1;
    if (g_hwnd) {
        DestroyWindow(g_hwnd);
    }
}

void blood_soup_win_destroy(void) {
    release_webview_objects();
    if (g_hwnd) {
        g_force_close = 1;
        DestroyWindow(g_hwnd);
        g_hwnd = NULL;
    }
    if (g_bg_brush) {
        DeleteObject(g_bg_brush);
        g_bg_brush = NULL;
    }
    free(g_url_w);
    g_url_w = NULL;
    free(g_data_dir_w);
    g_data_dir_w = NULL;
    free(g_title_w);
    g_title_w = NULL;
    if (g_com_inited) {
        CoUninitialize();
        g_com_inited = false;
    }
    g_app_ready = 0;
    g_force_close = 0;
    g_is_fullscreen = 0;
    g_init_failed = 0;
}
