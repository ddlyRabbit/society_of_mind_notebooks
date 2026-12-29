#pragma once
#include <functional>
#include <string>
namespace som_speech {
// The speech model's encoder as a program for Google's LiteRT. The app carries the program without its weights
// (encoder.head) and a list of where each one goes (encoder.map); they are copied from the speech model that the
// phone has already, so nothing more is downloaded. See scripts/make-speech-encoder.py.
void write_encoder(const std::string& model,const std::string& head,const std::string& map,const std::string& out,const std::function<bool()>& stopped);
}
