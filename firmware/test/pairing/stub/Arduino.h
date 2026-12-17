// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
// Arduino-Ersatz fuer die Host-Tests von Pairing.h und TunnelFrame.h (nur was diese brauchen).
#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>

class String {
 public:
  String() {}
  String(const char* c) : s_(c ? c : "") {}
  String(const std::string& s) : s_(s) {}
  explicit String(unsigned long n) : s_(std::to_string(n)) {}
  size_t length() const { return s_.size(); }
  const char* c_str() const { return s_.c_str(); }
  void reserve(size_t n) { s_.reserve(n); }
  char operator[](size_t i) const { return s_[i]; }
  bool operator==(const char* c) const { return s_ == c; }
  bool operator!=(const char* c) const { return s_ != c; }
  bool operator==(const String& o) const { return s_ == o.s_; }
  String& operator+=(const String& o) { s_ += o.s_; return *this; }
  String& operator+=(const char* c) { s_ += c; return *this; }
  String& operator+=(char c) { s_ += c; return *this; }
  friend String operator+(const String& a, const String& b) { return String(a.s_ + b.s_); }
  friend String operator+(const String& a, const char* b) { return String(a.s_ + b); }
  const std::string& str() const { return s_; }

 private:
  std::string s_;
};
