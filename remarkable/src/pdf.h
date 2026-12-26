#pragma once
#include <QFile>
#include <QImage>
#include <QSizeF>
#include <QJsonArray>
#include <QList>
#include <QString>
#include <functional>
#include <fpdfview.h>
class PdfDocument {
public:
 static constexpr qint64 maxBytes=200ll*1024*1024;
 explicit PdfDocument(const QString &filename);
 ~PdfDocument();
 PdfDocument(const PdfDocument &)=delete;
 PdfDocument &operator=(const PdfDocument &)=delete;
 int count()const; QSizeF size(int index)const;
 QImage render(int index,int pixelWidth,int pixelHeight)const;
 void exportAnnotated(const QString &destination,const QList<QJsonArray> &pageStrokes,const QList<QImage> &overlays={});
 void exportAnnotatedStreaming(const QString &destination,const std::function<QJsonArray(int)> &pageStrokes,const std::function<QImage(int)> &overlays);
 static QString digestFile(const QString &filename);
 static void verifiedCopy(const QString &source,const QString &destination,const QString &digest);
private:
 QFile file_; FPDF_FILEACCESS access_{}; FPDF_DOCUMENT doc_=nullptr;
};
