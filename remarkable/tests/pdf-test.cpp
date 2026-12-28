#include "pdf.h"
#include <QCoreApplication>
#include <QJsonObject>
#include <QFile>
#include <QTemporaryDir>
#include <QPainter>
#include <iostream>
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);if(argc!=2)return 2;
 try{
  QString original=QString::fromLocal8Bit(argv[1]);auto sha=PdfDocument::digestFile(original);PdfDocument doc(original);if(doc.count()!=2||doc.size(0)!=QSizeF(200,300)||doc.size(1)!=QSizeF(300,200))return 3;
  QTemporaryDir t;auto target=t.filePath("copy.pdf"),dest=t.filePath("annotated.pdf");PdfDocument::verifiedCopy(original,target,sha);
  auto before=doc.render(0,400,600),rotated=doc.render(1,600,400);
  QJsonObject stroke{{"id","test"},{"tool","pen"},{"width",.021},{"color","#ff0000"},{"points",QJsonArray{QJsonObject{{"x",.2},{"y",.4},{"pressure",.8}},QJsonObject{{"x",.8},{"y",.6},{"pressure",.8}}}}};
  QJsonObject marker=stroke;marker["tool"]="highlighter";marker["color"]="#00aa00";
  // The pencil on a page that is turned: a broad purple band near its right edge, as it is seen.
  QJsonObject lead{{"id","lead"},{"tool","pencil"},{"width",.02},{"color","#8000c0"},{"points",QJsonArray{QJsonObject{{"x",.9},{"y",.1},{"pressure",.8},{"tilt",95}},QJsonObject{{"x",.9},{"y",.45},{"pressure",.8},{"tilt",95}}}}};
  QImage overlay(600,400,QImage::Format_ARGB32);overlay.fill(Qt::transparent);{QPainter p(&overlay);p.fillRect(QRect(60,60,90,70),QColor("#0066ff"));}
  doc.exportAnnotated(dest,{QJsonArray{stroke},QJsonArray{marker,lead}},{QImage(),overlay});
  if(PdfDocument::digestFile(original)!=sha||PdfDocument::digestFile(target)!=sha)return 4;
  PdfDocument exported(dest);if(exported.count()!=2)return 5;auto after=exported.render(0,400,600),afterRotated=exported.render(1,600,400);
  int red=0,green=0,changed=0,changedRotated=0;
  for(int y=0;y<after.height();y++)for(int x=0;x<after.width();x++){auto c=after.pixelColor(x,y);if(c.red()>180&&c.green()<90&&c.blue()<90)red++;if(after.pixel(x,y)!=before.pixel(x,y))changed++;}
  for(int y=0;y<afterRotated.height();y++)for(int x=0;x<afterRotated.width();x++){auto c=afterRotated.pixelColor(x,y);if(c.green()>c.red()+15&&c.green()>c.blue()+15)green++;if(afterRotated.pixel(x,y)!=rotated.pixel(x,y))changedRotated++;}
  if(red<100||green<100||changed<100||changedRotated<100)return 6;
  // A normalized midpoint must land at the viewport midpoint on the rotated page.
  auto midpoint=afterRotated.pixelColor(300,200);if(midpoint.green()<=midpoint.red()+10)return 7;auto blue=afterRotated.pixelColor(100,90);if(blue.blue()<170||blue.red()>90)return 8;
  {int inside=0,outside=0;for(int y=0;y<400;y++)for(int x=0;x<600;x++){const auto c=afterRotated.pixelColor(x,y);if(c.red()>c.green()+40&&c.blue()>c.green()+40){if(std::abs(x-540)<=26&&y>20&&y<200)inside++;else outside++;}}if(inside<2500||outside){std::cerr<<"pencil "<<inside<<" inside, "<<outside<<" elsewhere\n";return 9;}}
  std::cout<<"PDFium lazy raster, rotated-page vector annotation and aligned image overlay export, immutable original passed ("<<red<<" pen pixels, "<<green<<" marker pixels).\n";return 0;
 }catch(const std::exception &e){std::cerr<<e.what()<<"\n";return 1;}
}
