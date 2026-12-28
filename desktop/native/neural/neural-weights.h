#pragma once
#include <string>
// Fills in the weights of encoder.mlmodel from whisper's own model file, as encoder.map says.
// size 0 is that Core ML file. On Windows size is 2 or 4: only the numbers, in half or whole precision,
// for npu/encoder-16.onnx or encoder-32.onnx, and npu/encoder.map counts numbers instead of bytes.
// Throws std::runtime_error when the file is not the model that the map was made for.
void write_neural_weights(const std::string& model,const std::string& map,const std::string& weights,int size=0);
