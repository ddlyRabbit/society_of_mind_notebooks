#pragma once
#include <QPainter>
#include <QVariantList>
namespace PagePaint {
void paper(QPainter &p,QSizeF size,const QString &style,const QVariantMap &meta={});
void stroke(QPainter &p,QSizeF size,const QVariantMap &stroke);
void objects(QPainter &p,QSizeF size,const QVariantList &items);
void registerFonts();
/** How a typed note stands on a page of that size, the same on every screen and in a PDF. height: what all of it needs, as
 * a share of the page. When the page ends first: line is the stored line that no longer fits, and at how much of its shown
 * text still does. */
struct TextFit{double height=0;int line=-1,at=0;};
TextFit fitText(const QVariantMap &object,QSizeF page);
}
