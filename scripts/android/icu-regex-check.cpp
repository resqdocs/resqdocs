#include <unicode/regex.h>
#include <unicode/unistr.h>
#include <iostream>
#include <string>
int main(){ std::string line; int bad=0;
 while(std::getline(std::cin,line)){ if(line.empty())continue; UErrorCode st=U_ZERO_ERROR; UParseError pe;
  icu::RegexPattern* p=icu::RegexPattern::compile(icu::UnicodeString::fromUTF8(line),0,pe,st);
  if(U_FAILURE(st)){ std::cout<<"FEHLER "<<u_errorName(st)<<" @"<<pe.offset<<": "<<line<<"\n"; bad++;} else std::cout<<"ok: "<<line<<"\n"; delete p; }
 return bad?1:0; }
