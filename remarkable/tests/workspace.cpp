#include "workspace.h"
#include <QCoreApplication>
#include <QTemporaryDir>
#include <iostream>
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);
 QTemporaryDir tmp;
 QString doc,page,second;
 {
  Workspace w(tmp.path());
  w.create("Scratch","ruled");doc=w.active();if(doc.isEmpty()||w.pages().size()!=1)return 1;
  page=w.pages()[0].toMap()["id"].toString();
  QVariantMap point{{"x",.4},{"y",.5},{"pressure",.6}};
  QVariantMap stroke{{"tool","pen"},{"color","#202020"},{"width",.003},{"points",QVariantList{point}}};
  if(!w.addStroke(page,stroke)||w.strokes(page).size()!=1)return 2;
  auto id=w.strokes(page)[0].toMap()["id"].toString();
  if(!w.erase(page,{id})||!w.strokes(page).isEmpty())return 3;
  if(!w.undo(page)||w.strokes(page).size()!=1||w.strokes(page)[0].toMap()["id"].toString()==id)return 4;
  w.grow(page);if(w.pages().size()!=2)return 5;
  second=w.pages()[1].toMap()["id"].toString();if(w.pages()[1].toMap()["template"]!="ruled")return 6;
  w.grow(page);if(w.pages().size()!=2)return 7;
  w.changePaper(second,"grid");w.rename("My notebook");
 }
 {Workspace w(tmp.path());if(w.documents().size()!=1)return 8;w.open(doc);if(w.title()!="My notebook"||w.pages().size()!=2||w.strokes(page).size()!=1||w.pages()[1].toMap()["template"]!="grid")return 9;
  QTemporaryDir secondRoot;w.switchRoot(secondRoot.path());if(!w.documents().isEmpty()||!w.active().isEmpty())return 10;
  w.switchRoot(tmp.path());if(w.documents().size()!=1)return 11;
 }
 std::cout<<"Offline persistence, automatic page growth, erase/undo and workspace isolation passed\n";return 0;
}
