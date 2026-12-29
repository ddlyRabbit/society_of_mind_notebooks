#pragma once
#include <string>
// The speech model's encoder on the Neural Engine of a Mac; whisper.cpp does the rest.
#ifdef _WIN32
void neural_use(const char* model,int threads); // The folder that neural_prepare filled.
#else
void neural_use(const char* model); // A compiled Core ML model, before whisper loads its own.
#endif
bool neural_loaded();
#ifdef _WIN32
bool neural_failed(); // It was asked for and is not there. whisper.cpp would quietly go on without.
#endif
// Makes that model on this Mac: weights from whisper's file, the program from parts/encoder.mlmodel.
// On Windows npu/npu-encoder.cpp does all of this for the NPU of a PC, or for its processor, and model is a folder.
// Returns false when this Mac has no Neural Engine that an app may choose (macOS 14 or later).
bool neural_prepare(const std::string& model,const std::string& parts,const std::string& folder);
