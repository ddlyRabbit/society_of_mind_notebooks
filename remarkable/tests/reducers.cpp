#include "reducer.h"
#include <QCoreApplication>
#include <QFile>
#include <QJsonDocument>
#include <iostream>
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);
 if(argc!=3)return 2;
 try{
  QFile in(argv[1]);if(!in.open(QIODevice::ReadOnly))return 3;
  auto groups=QJsonDocument::fromJson(in.readAll()).object();
  Reducer reducer;QJsonObject result;
  for(auto key:groups.keys()){if(key=="folders")result[key]=reducer.folders(groups[key].toArray());else result[key]=reducer.document(groups[key].toArray());}
  QFile out(argv[2]);if(!out.open(QIODevice::WriteOnly))return 4;out.write(QJsonDocument(result).toJson(QJsonDocument::Compact));
  std::cout<<"Shared reducers executed in native Qt JS engine\n";return 0;
 }catch(const std::exception &e){std::cerr<<e.what()<<"\n";return 1;}
}
