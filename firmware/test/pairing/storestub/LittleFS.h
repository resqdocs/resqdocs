// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
// LittleFS-Ersatz im Speicher fuer den Host-Test von PairingStore.h. failWrites simuliert ein volles
// Dateisystem; rename ersetzt wie lfs_rename eine vorhandene Datei.
#pragma once
#include <map>
#include <memory>
#include <string>
#include <vector>

struct FsMem {
  std::map<std::string, std::vector<uint8_t>> files;
  bool failWrites = false;
  int renames = 0;
};
inline FsMem fsMem;

class File {
 public:
  File() {}
  File(const std::string& p, bool w) : path_(p), write_(w), ok_(true) {
    if (w) fsMem.files[p].clear();
  }
  explicit operator bool() const { return ok_; }
  size_t write(const uint8_t* b, size_t n) {
    if (fsMem.failWrites) return 0;
    auto& v = fsMem.files[path_];
    v.insert(v.end(), b, b + n);
    return n;
  }
  size_t read(uint8_t* b, size_t n) {
    auto& v = fsMem.files[path_];
    size_t k = 0;
    while (k < n && pos_ < v.size()) b[k++] = v[pos_++];
    return k;
  }
  void close() {}

 private:
  std::string path_;
  bool write_ = false;
  bool ok_ = false;
  size_t pos_ = 0;
};

struct LittleFSStub {
  File open(const char* p, const char* mode) {
    const bool w = mode[0] == 'w';
    if (!w && !fsMem.files.count(p)) return File();
    return File(p, w);
  }
  bool exists(const char* p) { return fsMem.files.count(p) > 0; }
  bool remove(const char* p) { return fsMem.files.erase(p) > 0; }
  bool rename(const char* a, const char* b) {
    if (!fsMem.files.count(a)) return false;
    fsMem.files[b] = fsMem.files[a];
    fsMem.files.erase(a);
    fsMem.renames++;
    return true;
  }
};
inline LittleFSStub LittleFS;
