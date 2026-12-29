#!/usr/bin/env python3
"""Shows without any NPU that the makers' own compilers take the encoder, on a Windows or Linux computer.

  check-npu-makers.py intel <folder> 4000        Intel's compiler, for 3720 (Core Ultra 1), 4000 (2) or 5010 (3)
  check-npu-makers.py snapdragon <folder> 2      Qualcomm's, for Snapdragon X, with that much optimization
  check-npu-makers.py same <folder> 2            Qualcomm's NPU played by the processor: does it hear the same?
folder has encoder.onnx and encoder.bin, as "som-desktop-speech prepare" writes them with SOM_TEST_NEURAL=1.
AMD's compiler works only on a PC with an AMD NPU. Needs openvino, onnx, onnxruntime and onnxruntime-qnn."""
import os, sys, time
from pathlib import Path
import numpy as np
what,folder,more=sys.argv[1],Path(sys.argv[2]),sys.argv[3:]
start=time.time();said=lambda *a:print(f'{time.time()-start:6.0f} s',*a,flush=True)
if what=='intel':
    import openvino as ov
    core=ov.Core();model=core.read_model(folder/'encoder.onnx')
    made=core.compile_model(model,'NPU',{'NPU_PLATFORM':more[0],'NPU_COMPILER_TYPE':'PLUGIN','CACHE_DIR':''}).export_model()
    said('PASS Intel',more[0],len(made.getvalue() if hasattr(made,'getvalue') else made),'bytes');sys.exit()
import onnxruntime as ort, onnxruntime_qnn as qnn
def npu(level):
    ort.register_execution_provider_library('QNN',qnn.get_library_path())
    device=[d for d in ort.get_ep_devices() if d.ep_name=='QNN'][:1];o=ort.SessionOptions()
    o.add_provider_for_devices(device,{'backend_path':qnn.get_qnn_htp_path(),'soc_model':'60','htp_arch':'73','htp_graph_finalization_optimization_mode':level,'offload_graph_io_quantization':'0'})
    o.add_session_config_entry('session.disable_cpu_ep_fallback','1');return o
if what=='snapdragon':
    to=folder/f'made-{more[0]}.onnx';ort.ModelCompiler(npu(more[0]),str(folder/'encoder.onnx'),embed_compiled_data_into_model=False).compile_to_file(str(to))
    said('PASS Snapdragon X, optimization',more[0],{f.name:f.stat().st_size for f in folder.iterdir() if f.name.startswith(to.stem)})
else:
    # A sound's picture as whisper gets it: smooth, between -1 and 1.5.
    r=np.random.default_rng(3).standard_normal((128,3000)).astype(np.float32)
    for axis,n in ((1,25),(0,9)):r=np.apply_along_axis(lambda v:np.convolve(v,np.ones(n)/n,'same'),axis,r)
    mel=np.clip(r/np.abs(r).max()*2,-1,1.5)[None].astype(np.float16)
    # Playing all 32 layers would take a day. The first few have every kind of step in them.
    import onnx
    m=onnx.load(str(folder/'encoder.onnx'),load_external_data=False);keep=[];last=None;layers=int(more[0]) if more else 2
    for n in m.graph.node:
        keep.append(n)
        if last:break
        last=any(i.startswith(f'encoder.blocks.{layers-1}.mlp.2.bias') for i in n.input)
    used={i for n in keep for i in n.input};given=[w for w in m.graph.initializer if w.name in used];kind=m.graph.output[0].type.tensor_type.elem_type
    cut=onnx.helper.make_model(onnx.helper.make_graph(keep,'part',m.graph.input,[onnx.helper.make_tensor_value_info(keep[-1].output[0],kind,[1,1500,1280])],given),opset_imports=m.opset_import);cut.ir_version=m.ir_version;onnx.save(cut,str(folder/'part.onnx'));said(len(keep),'of',len(m.graph.node),'steps, the last is',keep[-1].op_type)
    a=ort.InferenceSession(str(folder/'part.onnx'),providers=['CPUExecutionProvider']).run(None,{'mel':mel})[0].astype(np.float32)[0];said('processor',a.shape)
    s=ort.InferenceSession(str(folder/'part.onnx'),npu('1'));said('ready');b=s.run(None,{'mel':mel})[0].astype(np.float32)[0];said('played NPU')
    like=(a*b).sum(-1)/np.linalg.norm(a,axis=-1)/np.linalg.norm(b,axis=-1);said('alike: mean',float(like.mean()),'least',float(like.min()));assert np.isfinite(b).all() and like.mean()>.99;said('PASS the same encoding')
