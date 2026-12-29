#pragma once
#include <atomic>
#include <string>
#include <vector>
struct whisper_context;
struct whisper_vad_context;
struct ggml_backend;
namespace som_speech {
class Engine final {
  whisper_context* context_ = nullptr;
  whisper_vad_context* vad_ = nullptr;
  ggml_backend* started_ = nullptr;
  std::atomic<bool> cancelled_{false};
  int threads_;
  bool gpu_;
  bool fast_ = false;
  int graphics_index_ = 0;
  std::string model_path_;
  std::string gpu_name_;
  void load_model();
public:
  Engine(const std::string& path, const std::string& vadPath, int threads, bool request_gpu);
  ~Engine();
  Engine(const Engine&) = delete;
  Engine& operator=(const Engine&) = delete;
  std::string probe_language(const std::vector<float>& pcm);
  std::string transcribe(const std::vector<float>& pcm, const std::string& language);
  void cancel() { cancelled_.store(true); }
  bool cancelled() const { return cancelled_.load(); }
  bool gpu_requested() const { return gpu_; }
  // The graphics chip's quicker attention. Set it before the model is loaded.
  void fast_attention(bool on) { fast_ = on; }
  // Loads the model now, on the graphics chip or not at all.
  void require_gpu();
  std::string gpu_name() const { return gpu_name_; }
};
bool gpu_compiled();
}
