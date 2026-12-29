#!/usr/bin/env python3
"""Writes speech-encoder.head and speech-encoder.map: the encoder of whisper large-v3-turbo as a program for Google's
LiteRT, without its weights, and the list of where they go.

  pip install ai-edge-litert numpy
  python3 scripts/make-speech-encoder.py thewhisper-turbo-q5_0.ggml whole.tflite int8 android/app/src/main/speechNotices/speech-encoder

The phone has the weights already, in the speech model that it downloads. encoder-file.cpp copies them from there, as
whole numbers of 8 bits with one scale for each row, so nothing more is downloaded and no second copy of the model is
published. whole.tflite is the finished file, to compare with or to try on a computer; it is not kept."""
import sys,struct,numpy as np,flatbuffers
from ai_edge_litert import schema_py_generated as t
MELS,FRAMES,CTX,STATE,HEADS,LAYERS=128,3000,1500,1280,20,32
src,dst,kind=sys.argv[1:4]
def ggml(path):
    f=open(path,'rb');num=lambda:struct.unpack('<i',f.read(4))[0]
    assert num()==0x67676d6c;[num() for _ in range(11)];m,b=num(),num();f.seek(m*b*4,1)
    for _ in range(num()):f.seek(num(),1)
    out={}
    while True:
        h=f.read(12)
        if len(h)<12:return out
        dims,length,ty=struct.unpack('<3i',h);ne=[num() for _ in range(dims)];name=f.read(length).decode();n=int(np.prod(ne))
        size={0:4*n,1:2*n,6:n//32*22}[ty];raw=f.read(size)
        if not name.startswith('encoder.'):continue
        if ty==0:x=np.frombuffer(raw,'<f4')
        elif ty==1:x=np.frombuffer(raw,'<f2').astype('f4')
        else:
            r=np.frombuffer(raw,np.uint8).reshape(-1,22);d=r[:,:2].copy().view('<f2').astype('f4');high=np.unpackbits(r[:,2:6],axis=1,bitorder='little').astype(np.int16)
            q=r[:,6:];x=((np.concatenate([q&15,q>>4],1).astype(np.int16)|high<<4)-16).astype('f4')*d
        out[name]=x.reshape(ne[::-1])
W=ggml(src);print(len(W),'weights')
B=t.BuiltinOperator;TT=t.TensorType
class G:
    def __init__(s):s.tensors=[];s.blobs=[b''];s.ops=[];s.codes={};s.from_model={};s.scales=[]
    def tensor(s,shape,ty=TT.FLOAT32,data=None,name='',scale=None,given=None):
        x=t.TensorT();x.shape=list(shape);x.type=ty;x.name=name or f't{len(s.tensors)}';x.buffer=0;x.hasRank=True
        if data is not None:s.blobs.append(np.ascontiguousarray(data).tobytes());x.buffer=len(s.blobs)-1
        if given:s.from_model[len(s.blobs)-1]=given
        if scale is not None:s.scales.append((given[1],scale.astype('<f4').tobytes()))
        if scale is not None:q=t.QuantizationParametersT();q.scale=scale.astype('f4');q.zeroPoint=np.zeros(len(scale),np.int64);q.quantizedDimension=0;x.quantization=q
        s.tensors.append(x);return len(s.tensors)-1
    def op(s,code,ins,shape,options=None,ty=TT.FLOAT32,version=1):
        o=t.OperatorT();key=(code,version);o.opcodeIndex=s.codes.setdefault(key,len(s.codes));o.inputs=ins;out=s.tensor(shape,ty);o.outputs=[out]
        if options is not None:o.builtinOptions=options;n=type(options).__name__[:-1];o.builtinOptionsType=getattr(t.BuiltinOptions,n)
        s.ops.append(o);return out
g=G()
def make(c,**k):
    o=c()
    for a,v in k.items():assert hasattr(o,a),(c,a);setattr(o,a,v)
    return o
ints={}
def I(*v):
    if v not in ints:ints[v]=g.tensor([len(v)],TT.INT32,np.array(v,np.int32))
    return ints[v]
nums={}
def F(v):
    if v not in nums:nums[v]=g.tensor([1],TT.FLOAT32,np.array([v],'f4'))
    return nums[v]
f32=lambda a,name,given=None:g.tensor(a.shape,TT.FLOAT32,a.astype('f4'),name,given=given)
def weight(a,name):
    if kind=='fp16':h=g.tensor(a.shape,TT.FLOAT16,a.astype('f2'),name+'.h');return g.op(B.DEQUANTIZE,[h],a.shape,make(t.DequantizeOptionsT),version=3)
    s=np.maximum(np.abs(a).max(1),1e-9)/127;return g.tensor(a.shape,TT.INT8,np.clip(np.rint(a/s[:,None]),-127,127).astype(np.int8),name,s,given=('int8',name+'.weight'))
def shape_of(x):return list(g.tensors[x].shape)
def add(a,b):return g.op(B.ADD,[a,b],shape_of(a),make(t.AddOptionsT))
def mul(a,b):return g.op(B.MUL,[a,b],shape_of(a),make(t.MulOptionsT))
def linear(x,n,bias=True):
    w=W[n+'.weight'];s=shape_of(x);s[-1]=w.shape[0]
    return g.op(B.FULLY_CONNECTED,[x,weight(w,n),f32(W[n+'.bias'].reshape(-1),n+'.b',('float',n+'.bias')) if bias else -1],s,make(t.FullyConnectedOptionsT,keepNumDims=True,asymmetricQuantizeInputs=False),version=5 if kind=='fp16' else 9)
def norm(x,n):
    s=shape_of(x);m=s[:-1]+[1];ax=I(len(s)-1);R=lambda v:g.op(B.MEAN,[v,ax],m,make(t.ReducerOptionsT,keepDims=True))
    d=g.op(B.SUB,[x,R(x)],s,make(t.SubOptionsT));v=R(g.op(B.MUL,[d,d],s,make(t.MulOptionsT)))
    y=mul(d,g.op(B.RSQRT,[g.op(B.ADD,[v,F(1e-5)],m,make(t.AddOptionsT))],m));return add(mul(y,f32(W[n+'.weight'].reshape(-1),n,('float',n+'.weight'))),f32(W[n+'.bias'].reshape(-1),n+'.b',('float',n+'.bias')))
gelu=lambda x:g.op(B.GELU,[x],shape_of(x),make(t.GeluOptionsT,approximate=False))
reshape=lambda x,s:g.op(B.RESHAPE,[x,I(*s)],s,make(t.ReshapeOptionsT,newShape=s))
def turn(x,p):s=shape_of(x);return g.op(B.TRANSPOSE,[x,I(*p)],[s[i] for i in p],make(t.TransposeOptionsT))
def conv(x,n,stride):
    w=W[n+'.weight'].transpose(0,2,1)[:,None];s=shape_of(x);pads=g.tensor([4,2],TT.INT32,np.array([[0,0],[0,0],[1,1],[0,0]],np.int32));p=g.op(B.PAD,[x,pads],[1,1,s[2]+2,s[3]],make(t.PadOptionsT))
    return g.op(B.CONV_2D,[p,f32(w,n,('turned',n+'.weight')),f32(W[n+'.bias'].reshape(-1),n+'.b',('float',n+'.bias'))],[1,1,(s[2]+2-3)//stride+1,STATE],make(t.Conv2DOptionsT,padding=t.Padding.VALID,strideW=stride,strideH=1,dilationWFactor=1,dilationHFactor=1))
mel=g.tensor([1,1,FRAMES,MELS],name='mel');x=gelu(conv(mel,'encoder.conv1',1));x=gelu(conv(x,'encoder.conv2',2));x=add(x,f32(W['encoder.positional_embedding'].reshape(1,1,CTX,STATE),'place',('float','encoder.positional_embedding')))
D=STATE//HEADS
for i in range(LAYERS):
    n=f'encoder.blocks.{i}.';y=norm(x,n+'attn_ln');h=lambda v:turn(reshape(v,[1,CTX,HEADS,D]),[0,2,1,3])
    q=mul(h(linear(y,n+'attn.query')),F(D**-.5));k=h(linear(y,n+'attn.key',False));v=h(linear(y,n+'attn.value'))
    a=g.op(B.BATCH_MATMUL,[q,k],[1,HEADS,CTX,CTX],make(t.BatchMatMulOptionsT,adjX=False,adjY=True));a=g.op(B.SOFTMAX,[a],[1,HEADS,CTX,CTX],make(t.SoftmaxOptionsT,beta=1.0))
    y=g.op(B.BATCH_MATMUL,[a,v],[1,HEADS,CTX,D],make(t.BatchMatMulOptionsT,adjX=False,adjY=False))
    x=add(x,linear(reshape(turn(y,[0,2,1,3]),[1,1,CTX,STATE]),n+'attn.out'));x=add(x,linear(gelu(linear(norm(x,n+'mlp_ln'),n+'mlp.0')),n+'mlp.2'))
x=norm(x,'encoder.ln_post');g.tensors[x].name='heard'
def build(places):
    m=t.ModelT();m.version=3;m.description='whisper encoder';m.operatorCodes=[]
    for (code,ver),_ in sorted(g.codes.items(),key=lambda z:z[1]):c=t.OperatorCodeT();c.builtinCode=code;c.deprecatedBuiltinCode=min(code,127);c.version=ver;m.operatorCodes.append(c)
    m.buffers=[]
    for i,b in enumerate(g.blobs):
        r=t.BufferT()
        if len(b)>=1024:r.offset,r.size=places[i],len(b)
        elif b:r.data=np.frombuffer(b,np.uint8)
        m.buffers.append(r)
    s=t.SubGraphT();s.tensors=g.tensors;s.operators=g.ops;s.inputs=[mel];s.outputs=[x];s.name='main';m.subgraphs=[s]
    d=t.SignatureDefT();d.signatureKey='serving_default';d.subgraphIndex=0;a=t.TensorMapT();a.name='mel';a.tensorIndex=mel;b=t.TensorMapT();b.name='heard';b.tensorIndex=x;d.inputs=[a];d.outputs=[b];m.signatureDefs=[d]
    fb=flatbuffers.Builder(1<<20);fb.Finish(m.Pack(fb),b'TFL3');return bytes(fb.Output())
# The graph first, then the big weights one after another, each at a multiple of 64 bytes.
fake={i:1<<40 for i in range(len(g.blobs))};head=len(build(fake));at=(head+4095)//4096*4096;places={}
for i,b in enumerate(g.blobs):
    if len(b)>=1024:places[i]=at;at=(at+len(b)+63)//64*64
head=build(places);assert len(head)<=min(places.values())
whole=at;rows=[]
def spot(b,name):
    p=head.find(b);assert p>=0 and head.find(b,p+1)<0,('not found once',name);return p
for i,b in enumerate(g.blobs):
    if i in g.from_model:kind_,name=g.from_model[i];rows.append((places[i] if i in places else spot(b,name),kind_,name))
    else:assert i not in places,i
for name,b in g.scales:rows.append((spot(b,name),'scale',name))
if len(sys.argv)>4:
    empty=bytearray(head);size={}
    for at_,k,name in rows:
        n=W[name].size*(1 if k=='int8' else 4) if k!='scale' else W[name].shape[0]*4
        if at_<len(head):empty[at_:at_+n]=bytes(n)
    open(sys.argv[4]+'.head','wb').write(empty);open(sys.argv[4]+'.map','w').write(f'{whole} {len(rows)}\n'+''.join(f'{a} {k} {n}\n' for a,k,n in sorted(rows)))
with open(dst,'wb') as f:
    f.write(head)
    for i,p in places.items():assert p>=f.tell();f.write(b'\0'*(p-f.tell()));f.write(g.blobs[i])
    f.write(b'\0'*(whole-f.tell()))
print(dst,len(g.ops),'steps, graph',len(head)//1024,'KB, whole',f'{whole/1e6:.0f} MB,',len(rows),'places')
