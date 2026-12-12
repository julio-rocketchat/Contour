import Darwin

// A rename stays within one directory. RENAME_EXCL closes the race between
// checking for a collision and moving the file, including dangling symlinks.
let paths = CommandLine.arguments
guard paths.count == 3 else { exit(2) }
if renamex_np(paths[1], paths[2], UInt32(RENAME_EXCL)) != 0 {
    let code = errno
    fputs(code == EEXIST ? "A file with that name already exists." : String(cString: strerror(code)), stderr)
    exit(1)
}
