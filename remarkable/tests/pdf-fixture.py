"""Generate an original, minimal PDF with differently sized/rotated pages."""
import sys
from pathlib import Path
def make_pdf():
    stream=b"0 0 0 RG 1 w 20 20 m 180 20 l S\n"
    objs=[
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << >> /Contents 5 0 R >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Rotate 90 /Resources << >> /Contents 5 0 R >>",
        f"<< /Length {len(stream)} >>\nstream\n".encode()+stream+b"endstream"
    ]
    result=b"%PDF-1.4\n"; offsets=[]
    for i,body in enumerate(objs,1):
        offsets.append(len(result));result+=f"{i} 0 obj\n".encode()+body+b"\nendobj\n"
    xref=len(result)
    result+=b"xref\n0 6\n0000000000 65535 f \n"+b"".join(f"{off:010} 00000 n \n".encode() for off in offsets)
    result+=f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return result
Path(sys.argv[1]).write_bytes(make_pdf())
