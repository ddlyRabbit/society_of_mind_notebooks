import {SILERO_VAD} from './meeting-vad.js';
// Public model assets only. No meeting content is ever supplied to a download URL.
// The SHA-256 of every file is validated before writing and again before inference.
export const SPEECH_PACKS=Object.freeze({
 'english-tiny':Object.freeze({label:'English compact',languages:'English only',repo:'onnx-community/whisper-tiny.en',revision:'794207fec2761281fe63a23a94b7e9f53a4efbc1',model:'Whisper tiny.en, 8-bit ONNX',notice:'Approximate draft transcription; review all text, especially names, technical terms and overlapping voices.',
 files:Object.freeze({
 'config.json':[2197,'251ea843b5901a99efa58c0b99b8052c6019aa3e7d2baf46693a1128ff606233'],
 'generation_config.json':[1646,'7b2e8451ed5f118e75fdd991409d72119d21d2fef1eba9723f68fb9c57fe5dc9'],
 'preprocessor_config.json':[339,'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
 'tokenizer.json':[2405679,'5eb60cec1e77aeeb6869a2bb5a8e01a84c3fe5d072d75369343021fe6f5310d0'],
 'tokenizer_config.json':[282662,'93879c3dccdd4b976f709acd85b44778873f30c275e67026f30ca1e4c975230c'],
 'special_tokens_map.json':[2173,'98bdf3ec5b32e31575b02f64b0a32bde7c0449075d34484a7df9bdd3cdeb9fb9'],
 'normalizer.json':[52666,'bf1c507dc8724ca9cf9903640dacfb69dae2f00edee4f21ceba106a7392f26dd'],
 'added_tokens.json':[34604,'560be47bea388757f8d4cc185c5d82067426cbb6361e38016dd90ddc01ab203a'],
 'merges.txt':[456318,'1ce1664773c50f3e0cc8842619a93edc4624525b728b188a9e0be33b7726adc5'],
 'vocab.json':[999186,'f6bd25a65e4e63ca31360e9fb11c7e4f9a391a78385d640acd814092dd6eee4f'],
 'onnx/encoder_model_quantized.onnx':[10124993,'e93ec822f16a8fd264e7de972ad17d615ea7334b75a52d54c50c2e18dd503a25'],
 'onnx/decoder_model_merged_quantized.onnx':[30718858,'c0592d0749413c960569e1c7fb806b060d5d18f3ebad4a95cbf9a77dc6e9be52']
 })}) ,
 'multilingual-base':Object.freeze({label:'Multilingual larger',languages:'Multilingual; language hint optional',repo:'onnx-community/whisper-base',revision:'27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',model:'Whisper base, 8-bit ONNX',notice:'Larger multilingual model; accuracy varies by language, recording, speaker and noise. Review all transcript text.',files:Object.freeze({
 'added_tokens.json':[34604,'9715fd2243b6f06a5858b5e32950d2853f73dd5bc201aafcf76f5082a2d8acd1'],
 'config.json':[2243,'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b'],
 'generation_config.json':[3832,'61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0'],
 'merges.txt':[493869,'2df2990a395e35e8dfbc7511e08c12d56018d8d04691e0133e5d63b21e154dc6'],
 'normalizer.json':[52666,'bf1c507dc8724ca9cf9903640dacfb69dae2f00edee4f21ceba106a7392f26dd'],
 'onnx/decoder_model_merged_quantized.onnx':[53693315,'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b'],
 'onnx/encoder_model_quantized.onnx':[23201314,'5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46'],
 'preprocessor_config.json':[339,'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
 'special_tokens_map.json':[2194,'e67ae3a0aaa99abcd9f187138e12db1f65c16a14761c50ef10eef2c174a7a691'],
 'tokenizer.json':[2480466,'27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
 'tokenizer_config.json':[282682,'2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573'],
 'vocab.json':[1036584,'50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a']
 })}),
 'multilingual-small':Object.freeze({"label":"Multilingual quality (more memory and processing time)","languages":"Multilingual; language hint optional","repo":"onnx-community/whisper-small","revision":"36050c46d777d46dc4b5f43f6d90574fc38f8732","model":"Whisper small, 8-bit ONNX","notice":"Higher capacity; slower and requires more memory. Accuracy varies; not benchmarked on your device.",files:Object.freeze({"config.json":[2227,"457854d452f17661e197d74aee12b8e74fb75ba30ebfaa7426d0d61ea1e08a18"],"generation_config.json":[3893,"f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0"],"preprocessor_config.json":[339,"a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],"tokenizer.json":[2480466,"27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"],"tokenizer_config.json":[282683,"2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce"],"special_tokens_map.json":[2194,"e67ae3a0aaa99abcd9f187138e12db1f65c16a14761c50ef10eef2c174a7a691"],"normalizer.json":[52666,"bf1c507dc8724ca9cf9903640dacfb69dae2f00edee4f21ceba106a7392f26dd"],"added_tokens.json":[34604,"9715fd2243b6f06a5858b5e32950d2853f73dd5bc201aafcf76f5082a2d8acd1"],"merges.txt":[493869,"2df2990a395e35e8dfbc7511e08c12d56018d8d04691e0133e5d63b21e154dc6"],"vocab.json":[1036584,"50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a"],"onnx/encoder_model_quantized.onnx":[92326160,"a43a83f3c5361cd591cfa7c36f14b43cf7cb22f47a415cc14a8d557be800fa92"],"onnx/decoder_model_merged_quantized.onnx":[156750845,"ec07c3cbb64172c39791e26ee870a65ac22b458c36722bfe2776b3dbf741e0c9"]})})
});
export function packFor(id){const p=SPEECH_PACKS[id];if(!p)throw Error('Unsupported speech model');return p;}
export function hasVerifiedVad(pack){return pack?.vadVerified===true&&pack.vadVersion===SILERO_VAD.version&&pack.vadModelSHA256===SILERO_VAD.sha256;}
export function packSize(id){const pack=packFor(id);return Object.values(pack.files).reduce((s,[n])=>s+n,hasVerifiedVad(pack)?SILERO_VAD.bytes:0);}
export function packAssetURL(pack,file){if(!Object.hasOwn(pack.files,file))throw Error('Invalid model asset');return 'https://huggingface.co/'+pack.repo+'/resolve/'+pack.revision+'/'+file;}
