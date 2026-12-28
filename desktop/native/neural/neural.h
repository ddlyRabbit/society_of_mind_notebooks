#pragma once
#include <string>
// The speech model's encoder on the Neural Engine of a Mac; whisper.cpp does the rest.
void neural_use(const char* model); // A compiled Core ML model, before whisper loads its own.
bool neural_loaded();
// Makes that model on this Mac: weights from whisper's file, the program from parts/encoder.mlmodel.
// Returns false when this Mac has no Neural Engine that an app may choose (macOS 14 or later).
bool neural_prepare(const std::string& model,const std::string& parts,const std::string& folder);
