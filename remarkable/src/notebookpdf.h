#pragma once
#include <QList>
#include <QSizeF>
#include <QVariantList>
#include <functional>
class QPainter;
class QPdfWriter;
/** A notebook as a PDF that looks like the notebook: a meeting stands where it was put, the page is cut there and goes on
 *  below. The rules are those of web/src/section-export.js. Paper with writing on it is never broken; only a meeting that
 *  is too long for its page goes on over the next sheets. */
namespace NotebookPdf{
/** paint draws the whole page. meetings as Workspace::meetingBlocks gives them; y is where in the page each one stands,
 *  1 for below it. lowest: how far down the page is written on, 0 to 1. */
struct Page{QSizeF size;std::function<void(QPainter &)> paint;QVariantList meetings;double lowest=1;};
struct Word{double x,y;int size;bool bold;QString color,text;};
/** One line of a meeting. box: the tinted part it stands in. keep: never the last on a sheet. */
struct Row{double h=0;int box=-1;bool inside=true,keep=false,space=false,rule=false,pill=false,dot=false;QList<Word> words;};
struct Cut{int page;double from,to,at;};
struct Line{Row row;double at;int meeting;};
struct Sheet{QSizeF size;QList<Cut> cuts;QList<Line> lines;};
QList<Row> rows(const QVariantMap &meeting);
QList<Sheet> plan(const QList<Page> &pages);
void write(QPdfWriter &writer,const QList<Page> &pages);
}
