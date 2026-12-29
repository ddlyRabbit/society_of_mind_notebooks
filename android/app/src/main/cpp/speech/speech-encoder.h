#pragma once
#include <string>
// The speech model's encoder, its largest part, on the phone's graphics chip through Google's LiteRT, which the app
// carries for its summaries. whisper.cpp does the rest on the processor.
namespace som_speech {
void use_encoder(const std::string& program); // The file that write_encoder made. Before the model is loaded.
bool encoder_loaded();
std::string encoder_problem();
}
