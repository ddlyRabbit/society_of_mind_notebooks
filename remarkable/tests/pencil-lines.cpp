#include "graphite.h"
#include <QCoreApplication>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <iostream>
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);if(argc!=3)return 2;
 QFile in(argv[1]);if(!in.open(QIODevice::ReadOnly))return 3;QJsonArray out;
 for(const auto &v:QJsonDocument::fromJson(in.readAll()).array()){
  const auto l=v.toObject();const auto page=l["page"].toArray();const auto points=l["points"].toArray().toVariantList();const QSize size(page[0].toInt(),page[1].toInt());
  Graphite::Line whole(l["width"].toDouble(),size,QColor(l["color"].toString())),growing(l["width"].toDouble(),size,QColor(l["color"].toString()));whole.add(points);
  // Drawn bit by bit, as under a pen, it ends up the same.
  for(int n=1;n<=points.size();n+=3)growing.add(points.mid(0,n),96);growing.add(points,96);
  const auto box=whole.box();if(growing.image().copy(QRect(box.topLeft()-growing.box().topLeft(),box.size()))!=whole.image()){std::cerr<<"A growing line differs from the finished one\n";return 4;}
  QJsonArray alpha,widths;for(int y=0;y<box.height();y++)for(int x=0;x<box.width();x++)alpha.append(qAlpha(whole.image().pixel(x,y)));
  for(int i=0;i<qMin(5,int(points.size()));i++)widths.append(Graphite::width(points[i].toMap()));
  out.append(QJsonObject{{"box",QJsonArray{box.x(),box.y(),box.width(),box.height()}},{"alpha",alpha},{"widths",widths}});
 }
 QFile f(argv[2]);if(!f.open(QIODevice::WriteOnly))return 5;f.write(QJsonDocument(out).toJson(QJsonDocument::Compact));return 0;
}
