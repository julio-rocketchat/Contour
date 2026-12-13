"""Read image representations only; never resolve clipboard paths or file promises."""
import os
import selectors
import shutil
import subprocess
import sys
import time

from image_assets import MAX_BYTES, import_bytes, run_cli

IMAGE_TYPES = ('image/png', 'image/tiff', 'image/svg+xml', 'image/webp', 'image/jpeg', 'image/gif',
               'image/heic', 'image/heif', 'image/bmp', 'image/x-bmp', 'image/x-ms-bmp')
SIZE_ERROR = 'The clipboard image is empty or exceeds 40 MiB.'


def _read_command(args, limit, timeout):
    """Drain the selection incrementally: neither the owner nor its advertised size is trusted."""
    deadline = time.monotonic() + timeout
    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
        try:
            data = bytearray()
            with selectors.DefaultSelector() as selector:
                selector.register(process.stdout, selectors.EVENT_READ)
                while True:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0 or not selector.select(remaining):
                        raise TimeoutError('Timed out reading the clipboard image.')
                    chunk = os.read(process.stdout.fileno(), min(65536, limit + 1 - len(data)))
                    if not chunk:
                        break
                    data.extend(chunk)
                    if len(data) > limit:
                        raise ValueError(SIZE_ERROR)
            if process.wait(timeout=max(0, deadline - time.monotonic())):
                raise OSError('Could not read the clipboard image.')
            return bytes(data)
        except subprocess.TimeoutExpired as error:
            raise TimeoutError('Timed out reading the clipboard image.') from error
        finally:
            if process.poll() is None:
                process.kill()


def _linux_image():
    readers = []
    if os.environ.get('WAYLAND_DISPLAY') or os.environ.get('WAYLAND_SOCKET'):
        tool = shutil.which('wl-paste')
        if tool:
            readers.append(([tool, '--list-types'], [tool, '--no-newline', '--type']))
    if os.environ.get('DISPLAY'):
        tool = shutil.which('xclip')
        if tool:
            read = [tool, '-selection', 'clipboard', '-out', '-target']
            readers.append(([*read, 'TARGETS'], read))
    for query, read in readers:
        # Empty selections and unavailable display servers should not block text paste.
        try:
            targets = _read_command(query, 65536, 2).decode('utf-8', 'replace').splitlines()
        except OSError:
            continue
        offered = {target.partition(';')[0].strip().lower(): target for target in targets if '\x00' not in target}
        for mime in IMAGE_TYPES:
            if mime in offered:
                data = _read_command([*read, offered[mime]], MAX_BYTES, 10)
                if not data:
                    raise ValueError(SIZE_ERROR)
                return data, mime == 'image/svg+xml'
        return None
    return None


def _windows_image():
    import ctypes
    from ctypes import wintypes

    user = ctypes.WinDLL('user32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    user.OpenClipboard.argtypes = [wintypes.HWND]
    user.OpenClipboard.restype = wintypes.BOOL
    user.CloseClipboard.argtypes = []
    user.CloseClipboard.restype = wintypes.BOOL
    user.RegisterClipboardFormatW.argtypes = [wintypes.LPCWSTR]
    user.RegisterClipboardFormatW.restype = wintypes.UINT
    user.IsClipboardFormatAvailable.argtypes = [wintypes.UINT]
    user.IsClipboardFormatAvailable.restype = wintypes.BOOL
    user.EnumClipboardFormats.argtypes = [wintypes.UINT]
    user.EnumClipboardFormats.restype = wintypes.UINT
    user.GetClipboardData.argtypes = [wintypes.UINT]
    user.GetClipboardData.restype = wintypes.HANDLE
    kernel.GlobalSize.argtypes = [wintypes.HGLOBAL]
    kernel.GlobalSize.restype = ctypes.c_size_t
    kernel.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel.GlobalLock.restype = wintypes.LPVOID
    kernel.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel.GlobalUnlock.restype = wintypes.BOOL

    # Windows may briefly lock the clipboard while another application updates it.
    deadline = time.monotonic() + 0.25
    while not user.OpenClipboard(None):
        if time.monotonic() >= deadline:
            raise ctypes.WinError(ctypes.get_last_error())
        time.sleep(0.01)
    try:
        # Windows lists the source first, then synthesized formats. Its conversion
        # from a GDI bitmap to DIBV5 can insert 12 bytes before the pixels. Use
        # DIB for GDI, but retain alpha when the application supplied DIBV5.
        cf_bitmap, cf_tiff, cf_dib, cf_dibv5 = 2, 6, 8, 17
        first = user.EnumClipboardFormats(0)
        while first and first not in (cf_bitmap, cf_dib, cf_dibv5):
            first = user.EnumClipboardFormats(first)
        bitmaps = (cf_dibv5, cf_dib) if first == cf_dibv5 else (cf_dib, cf_dibv5)
        for name in ('PNG', *IMAGE_TYPES, cf_tiff, 'JFIF', 'WebP', *bitmaps):
            fmt = name if isinstance(name, int) else user.RegisterClipboardFormatW(name)
            if not fmt or not user.IsClipboardFormatAvailable(fmt):
                continue
            handle = user.GetClipboardData(fmt)
            if not handle:
                continue
            size = kernel.GlobalSize(handle)
            if not 0 < size <= MAX_BYTES:
                raise ValueError(SIZE_ERROR)
            address = kernel.GlobalLock(handle)
            if not address:
                raise ctypes.WinError(ctypes.get_last_error())
            try:
                data = ctypes.string_at(address, size)
            finally:
                kernel.GlobalUnlock(handle)
            # GlobalAlloc can round up the allocation; XML cannot include NUL padding.
            if name == 'image/svg+xml':
                return data.rstrip(b'\x00'), True
            return data, False
        return None
    finally:
        user.CloseClipboard()


def main(args):
    if len(args) != 2:
        raise ValueError('Invalid clipboard image request.')
    home, diagram = args
    image = _windows_image() if sys.platform == 'win32' else _linux_image()
    if image is None:
        return None
    data, svg = image
    return import_bytes(data, diagram, home, svg=svg)


if __name__ == '__main__':
    run_cli(main)
