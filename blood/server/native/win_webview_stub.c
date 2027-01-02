/* Non-Windows stub for the Blood Soup native Win32 + WebView2 host ABI. */
#include <stdint.h>

int32_t blood_soup_win_available(void) {
    return 0;
}

int32_t blood_soup_win_open(
    const uint8_t *url, uint64_t url_len,
    const uint8_t *user_data_dir, uint64_t dir_len,
    const uint8_t *title, uint64_t title_len,
    int32_t width, int32_t height
) {
    (void)url;
    (void)url_len;
    (void)user_data_dir;
    (void)dir_len;
    (void)title;
    (void)title_len;
    (void)width;
    (void)height;
    return -1;
}

int32_t blood_soup_win_pump(uint32_t timeout_ms) {
    (void)timeout_ms;
    return 0;
}

void blood_soup_win_set_app_ready(int32_t ready) {
    (void)ready;
}

void blood_soup_win_set_theme(int32_t mode) {
    (void)mode;
}

void blood_soup_win_minimize(void) {
}

int32_t blood_soup_win_set_fullscreen(int32_t enabled) {
    (void)enabled;
    return 0;
}

int32_t blood_soup_win_is_fullscreen(void) {
    return 0;
}

void blood_soup_win_close(void) {
}

void blood_soup_win_destroy(void) {
}
