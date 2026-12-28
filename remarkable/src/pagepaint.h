#pragma once
#include <QPainter>
#include <QVariantList>
namespace PagePaint {
void paper(QPainter &p,QSizeF size,const QString &style,const QVariantMap &meta={});
constexpr double graphiteOpacity=.32;
double graphiteRadius(double width,const QVariantMap &point,int layer);
void stroke(QPainter &p,QSizeF size,const QVariantMap &stroke);
void objects(QPainter &p,QSizeF size,const QVariantList &items);
void registerFonts();
}
