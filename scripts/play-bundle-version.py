#!/usr/bin/env python3
"""Prints the version name and code that a Play bundle's manifest holds, and with --expect NAME CODE stops when they differ.

The manifest in a bundle is aapt2's protocol-buffer form (Resources.proto): XmlNode.element(1) -> XmlElement.attribute(4)
-> XmlAttribute {name(2), value(3), compiled_item(6) -> Item.prim(7) -> Primitive.int_decimal_value(6)}.
"""
import sys,zipfile
def fields(b):
    i=0
    while i<len(b):
        key=0;s=0
        while True:
            x=b[i];i+=1;key|=(x&0x7f)<<s;s+=7
            if x<0x80:break
        n,w=key>>3,key&7
        if w==0:
            v=0;s=0
            while True:
                x=b[i];i+=1;v|=(x&0x7f)<<s;s+=7
                if x<0x80:break
            yield n,v
        elif w==2:
            l=0;s=0
            while True:
                x=b[i];i+=1;l|=(x&0x7f)<<s;s+=7
                if x<0x80:break
            yield n,b[i:i+l];i+=l
        elif w==5:yield n,b[i:i+4];i+=4
        elif w==1:yield n,b[i:i+8];i+=8
        else:raise ValueError('not a manifest')
def first(b,n):return next((v for k,v in fields(b) if k==n),None)
def version(manifest):
    element=first(manifest,1);out={}
    for k,attr in fields(element):
        if k!=4:continue
        name=(first(attr,2) or b'').decode();value=(first(attr,3) or b'').decode()
        if name=='versionName':out['name']=value
        if name=='versionCode':
            item=first(attr,6);prim=first(item,7) if item else None;code=first(prim,6) if prim else None
            out['code']=int(value) if value else code
    return out.get('name'),out.get('code')
if __name__=='__main__':
    with zipfile.ZipFile(sys.argv[1]) as z:name,code=version(z.read('base/manifest/AndroidManifest.xml'))
    print(f'Play bundle: version {name}, code {code}')
    if '--expect' in sys.argv:
        want=sys.argv[sys.argv.index('--expect')+1:][:2]
        if [name,str(code)]!=want:raise SystemExit(f'The Play bundle is {name} ({code}), the APK is {want[0]} ({want[1]})')
        print('PASS the Play bundle and the APK have the same version')
