"""Verify PT_LOAD alignment of all packaged 64-bit native Android libs, not merely ZIP alignment."""
import struct,sys,zipfile
assert len(sys.argv)==2,"Give one Android App Bundle"
checked=0
with zipfile.ZipFile(sys.argv[1]) as aab:
 for n in aab.namelist():
  if not n.endswith(".so") or not any("/"+x+"/" in n for x in ("arm64-v8a","x86_64")):continue
  b=aab.read(n);assert b[:4]==b"\x7fELF" and b[4]==2 and b[5] in (1,2),n
  end="<" if b[5]==1 else ">"
  offset=struct.unpack_from(end+"Q",b,32)[0]
  size,num=struct.unpack_from(end+"HH",b,54)
  loads=0
  for i in range(num):
   typ,flags,fileoff,vaddr,paddr,filesz,memsz,align=struct.unpack_from(end+"IIQQQQQQ",b,offset+i*size)
   if typ==1:
    loads+=1
    assert align>=16384 and align&(align-1)==0 and vaddr%align==fileoff%align, f"{n}: PT_LOAD alignment={align}, offset={fileoff}, virtual={vaddr}"
  assert loads,n
  checked+=1
print(f"Store AAB: {checked} 64-bit native libraries verified for 16 KiB PT_LOAD alignment")
