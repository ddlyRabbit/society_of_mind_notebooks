#pragma once
#include <QColor>
#include <QImage>
#include <QRect>
#include <QVariantList>
#include <vector>
class QPainter;
// The pencil, the same as in web/src/graphite.js: change both, or one drawing looks different on two devices.
namespace Graphite {
double lean(const QVariantMap &point);
/** The width of the line at a sample, as a part of the stroke's own width. */
double width(const QVariantMap &point);
/** The size a page is drawn at for a PDF: about 200 dots per inch on ordinary paper. */
QSize pdfPage(QSizeF points);
/** One pencil line on a page of so many pixels. add() takes the samples that are new. */
class Line {
public:
 Line(double strokeWidth,QSize page,const QColor &color);
 /** Returns the part of the page that changed. spare: room around it, for a line that goes on. */
 QRect add(const QVariantList &points,int spare=0);
 const QImage &image()const{return image_;}
 QRect box()const{return box_;}
 QSize page()const{return page_;}
private:
 struct Sample{double x,y,r,dark,core;};
 Sample sample(const QVariantMap &point)const;
 bool reach(const std::vector<Sample> &samples,int spare);
 QRect touch(const Sample &a,const Sample &b);
 void shade(const QRect &part);
 QSize page_;double unit_;QColor color_;QRect box_;std::vector<uchar> dark_;QImage image_;qsizetype taken_=0;bool begun_=false;Sample last_{};
};
}
