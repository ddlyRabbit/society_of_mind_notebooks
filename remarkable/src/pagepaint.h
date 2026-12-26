#pragma once
#include <QPainter>
#include <QVariantList>
namespace PagePaint {
void paper(QPainter &p,QSizeF size,const QString &style,const QVariantMap &meta={});
void stroke(QPainter &p,QSizeF size,const QVariantMap &stroke);
void objects(QPainter &p,QSizeF size,const QVariantList &items);
void registerFonts();
}
