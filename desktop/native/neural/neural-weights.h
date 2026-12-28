#pragma once
#include <string>
// Fills in the weights of encoder.mlmodel from whisper's own model file, as encoder.map says.
// Throws std::runtime_error when the file is not the model that the map was made for.
void write_neural_weights(const std::string& model,const std::string& map,const std::string& weights);
