#pragma once
#include <atomic>
#include <memory>
#include <string>
#include <vector>
struct whisper_context;
namespace som_speech {
class Engine final {
  whisper_context* context_ = nullptr;
  std::atomic<bool> cancelled_{false};
  int threads_;
  bool gpu_;
  std::string model_label_;
public:
  Engine(const std::string& path, int threads, bool request_gpu);
  ~Engine();
  Engine(const Engine&) = delete;
  Engine& operator=(const Engine&) = delete;
  std::string transcribe(const std::vector<float>& pcm, const std::string& language);
  void cancel() { cancelled_.store(true); }
  bool cancelled() const { return cancelled_.load(); }
  bool gpu_requested() const { return gpu_; }
};
bool gpu_compiled();
}
