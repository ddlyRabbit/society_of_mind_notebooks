"""Gives the Apple Silicon setup app a whole ad-hoc signature.

Go signs only the program, not the app around it. macOS then calls a downloaded copy "damaged" and
offers no way to open it. With the app's details sealed too, it asks the usual question about an
unknown developer instead. This is no Apple Developer signature and says nothing about who made it."""
import hashlib
import plistlib
import struct

RULES = {
    "^Resources/": True,
    "^Resources/.*\\.lproj/": {"optional": True, "weight": 1000.0},
    "^Resources/.*\\.lproj/locversion.plist$": {"omit": True, "weight": 1100.0},
    "^Resources/Base\\.lproj/": {"weight": 1010.0},
    "^version.plist$": True,
}
RULES2 = {
    ".*\\.dSYM($|/)": {"weight": 11.0},
    "^(.*/)?\\.DS_Store$": {"omit": True, "weight": 2000.0},
    "^(Frameworks|SharedFrameworks|PlugIns|Plug-ins|XPCServices|Helpers|MacOS|Library/(Automator|Spotlight|LoginItems))/":
        {"nested": True, "weight": 10.0},
    "^.*": True,
    "^Info\\.plist$": {"omit": True, "weight": 20.0},
    "^PkgInfo$": {"omit": True, "weight": 20.0},
    "^Resources/": {"weight": 20.0},
    "^Resources/.*\\.lproj/": {"optional": True, "weight": 1000.0},
    "^Resources/.*\\.lproj/locversion.plist$": {"omit": True, "weight": 1100.0},
    "^Resources/Base\\.lproj/": {"weight": 1010.0},
    "^[^/]+$": {"nested": True, "weight": 10.0},
    "^embedded\\.provisionprofile$": {"weight": 20.0},
    "^version\\.plist$": {"weight": 20.0},
}


def sha(data):
    return hashlib.sha256(data).digest()


def resources():
    """The list of sealed files. The app holds only its program and Info.plist, which are sealed on their own."""
    return plistlib.dumps(dict(files={}, files2={}, rules=RULES, rules2=RULES2))


def sign(program, identifier, info, sealed):
    """Replaces the signature Go wrote with one that also covers Info.plist and the list of files."""
    data = bytearray(program)
    if data[:4] != b"\xcf\xfa\xed\xfe":
        raise ValueError("Not a Mac program")
    at, link, text, signature = 32, None, None, None
    for _ in range(struct.unpack_from("<I", data, 16)[0]):
        cmd, size = struct.unpack_from("<II", data, at)
        if cmd == 0x19:
            name = bytes(data[at + 8:at + 24]).rstrip(b"\0")
            if name == b"__LINKEDIT":
                link = at
            elif name == b"__TEXT":
                text = struct.unpack_from("<QQ", data, at + 40)
        elif cmd == 0x1D:
            signature = at
        at += size
    if link is None or text is None or signature is None:
        raise ValueError("The program has no signature to replace")
    limit, old = struct.unpack_from("<II", data, signature + 8)
    if limit + old != len(data) or limit % 16:
        raise ValueError("The signature is not at the end of the program")
    ident = identifier.encode() + b"\0"
    requirements = struct.pack(">III", 0xFADE0C01, 12, 0)
    pages = (limit + 4095) // 4096
    first = 88 + len(ident) + 3 * 32
    directory_size = first + pages * 32
    total = 12 + 3 * 8 + directory_size + len(requirements) + 8
    total += -total % 16
    start = struct.unpack_from("<Q", data, link + 40)[0]
    length = limit + total - start
    struct.pack_into("<I", data, signature + 12, total)
    struct.pack_into("<Q", data, link + 32, length + -length % 16384)
    struct.pack_into("<Q", data, link + 48, length)
    code = bytes(data[:limit])
    directory = struct.pack(">IIIIIIIIIBBBBIIIIQQQQ", 0xFADE0C02, directory_size, 0x20400, 2, first, 88, 3, pages,
                            limit, 32, 2, 0, 12, 0, 0, 0, 0, 0, text[0], text[1], 1)
    directory += ident + sha(sealed) + sha(requirements) + sha(info)
    directory += b"".join(sha(code[i:i + 4096]) for i in range(0, limit, 4096))
    if len(directory) != directory_size:
        raise ValueError("The signature has the wrong size")
    parts, offset, index = [(0, directory), (2, requirements), (0x10000, struct.pack(">II", 0xFADE0B01, 8))], 36, b""
    for slot, blob in parts:
        index += struct.pack(">II", slot, offset)
        offset += len(blob)
    blob = struct.pack(">III", 0xFADE0CC0, offset, 3) + index + b"".join(b for _, b in parts)
    return code + blob.ljust(total, b"\0")
