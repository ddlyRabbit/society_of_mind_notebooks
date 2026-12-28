#pragma once
#include <QByteArray>
#include <QDir>
#include <QJsonArray>
#include <QJsonObject>
#include <QList>
#include <QMap>
#include <QPair>
#include <QSet>
#include <QString>
#include "reducer.h"
// One file per notebook on the tablet. Each change is added at its end, so saving a stroke
// never rewrites the notebook, and a change cut off by a flat battery is simply not there.
// Folder names share one more file. PDFs and pictures stay files of their own.
namespace NoteStore {
struct Row {QString path,digest;qint64 at=0,size=0;};
struct Rows {QList<Row> list;qint64 end=0;};
using Record=QPair<QString,QByteArray>;
inline const QString Folders=QStringLiteral("folders");
/** The notebook a record belongs to; empty for what stays a file of its own. */
QString notebookOf(const QString &path);
QStringList notebooks(const QDir &dir);
qint64 size(const QDir &dir,const QString &notebook);
/** Where every record is, without reading what is in it. */
Rows rows(const QDir &dir,const QString &notebook);
QByteArray read(const QDir &dir,const QString &notebook,const Row &row);
/** Adds records that are not there yet and waits until they are safely stored. */
QList<Row> append(const QDir &dir,const QString &notebook,const QList<Record> &records);
/** Takes back a notebook that was only just made and could not be finished. */
void discard(const QDir &dir,const QString &notebook);
/** Moves the small files of an older version in. Returns the notebooks with a file that failed its check; those files stay. */
QSet<QString> convert(const QDir &dir);
/** The single file a notebook is in Drive, as in web/src/notebook-files.js. */
QByteArray pack(const QMap<QString,QByteArray> &records);
QMap<QString,QByteArray> unpack(const QByteArray &bytes,const QString &notebook);
/** Throws unless the bytes are what the path and digest promise. */
void verify(const QString &path,const QString &digest,const QByteArray &bytes);
/** The list of notebooks. Only those that changed since the last look are read. */
struct Library {QMap<QString,QJsonObject> docs,folders;QJsonArray folderEvents;QSet<QString> broken;bool foldersOk=true;qint64 clock=0;int opened=0;};
Library library(const QDir &dir,Reducer &reducer);
QJsonArray events(const QDir &dir,const QString &notebook);
}
