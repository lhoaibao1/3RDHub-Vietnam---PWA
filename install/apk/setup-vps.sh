#!/bin/bash
# Cài trang tải app Android lên VPS: https://3rdhubvietnam.tech/install/app/android (owner, 2026-12-04).
#   curl -fsSL https://raw.githubusercontent.com/lhoaibao1/3RDHub-Vietnam---PWA/claude/upbeat-babbage-whfiod/install/apk/setup-vps.sh | sudo bash
# Làm: tạo /opt/3rdhub-apk (trang, icon, logo, APK mới nhất từ GitHub Releases), cron 10 phút tự lấy bản mới,
# gắn các location vào server {} của 3rdhubvietnam.tech trong nginx (có sao lưu, lỗi thì tự trả lại).
# Chạy lại bao nhiêu lần cũng được.
set -e
DOMAIN=3rdhubvietnam.tech
DIR=/opt/3rdhub-apk
SNIP=/etc/nginx/snippets/3rdhub-apk.conf
REPO=lhoaibao1/3RDHub-Vietnam---PWA
PAGE_BRANCH=claude/upbeat-babbage-whfiod

[ "$(id -u)" = 0 ] || { echo "Hãy chạy bằng sudo"; exit 1; }

echo "== 1. Script lấy APK + trang tải từ GitHub"
mkdir -p $DIR/web
cat > $DIR/sync.sh <<EOF
#!/bin/sh
# Lấy APK mới nhất (GitHub Releases) và trang tải (repo) về $DIR/web. Cron chạy mỗi 10 phút.
set -e
W=$DIR/web
RAW=https://raw.githubusercontent.com/$REPO
# Trang tải, icon, logo: luôn lấy bản mới (sửa trang trong repo là VPS tự nhận).
curl -fsSL -o \$W/index.html.tmp \$RAW/$PAGE_BRANCH/install/apk/index.html && mv \$W/index.html.tmp \$W/index.html || true
[ -f \$W/icon.png ] || curl -fsSL -o \$W/icon.png \$RAW/$PAGE_BRANCH/assets/icon.png
[ -f \$W/logo-white.png ] || curl -fsSL -o \$W/logo-white.png \$RAW/$PAGE_BRANCH/assets/logo-white.png
# APK: chỉ tải khi GitHub có bản mới.
J=\$(curl -fsSL https://api.github.com/repos/$REPO/releases/latest) || exit 0
TAG=\$(echo "\$J" | grep -m1 '"tag_name"' | cut -d'"' -f4)
DATE=\$(echo "\$J" | grep -m1 '"published_at"' | cut -d'"' -f4)
[ -n "\$TAG" ] || exit 0
[ "\$TAG" = "\$(cat $DIR/tag 2>/dev/null)" ] && [ -f \$W/3RDHub-Vietnam.apk ] && exit 0
curl -fsSL -o \$W/tmp.apk https://github.com/$REPO/releases/download/\$TAG/3RDHub-Vietnam.apk
mv \$W/tmp.apk \$W/3RDHub-Vietnam.apk
SIZE=\$(stat -c %s \$W/3RDHub-Vietnam.apk)
printf '{"tag":"%s","size":%s,"date":"%s"}\n' "\$TAG" "\$SIZE" "\$DATE" > \$W/info.json
echo "\$TAG" > $DIR/tag
echo "Đã cập nhật APK \$TAG"
EOF
chmod +x $DIR/sync.sh
$DIR/sync.sh
chmod 755 $DIR $DIR/web
chmod 644 $DIR/web/*
ls -la $DIR/web

echo "== 2. Tự lấy bản mới mỗi 10 phút"
echo "*/10 * * * * root $DIR/sync.sh >/dev/null 2>&1" > /etc/cron.d/3rdhub-apk
chmod 644 /etc/cron.d/3rdhub-apk

echo "== 3. Đoạn nginx cho /install/app/android"
mkdir -p /etc/nginx/snippets
cat > $SNIP <<EOF
# Trang tải app Android 3RDHub Vietnam (file do $DIR/sync.sh cập nhật).
location = /install/app/android {
    alias $DIR/web/index.html;
    default_type text/html;
    add_header Cache-Control "no-cache";
}
location = /install/app/android/ { return 301 /install/app/android; }
location = /install/app/android/3RDHub-Vietnam.apk {
    alias $DIR/web/3RDHub-Vietnam.apk;
    default_type application/vnd.android.package-archive;
    add_header Content-Disposition 'attachment; filename="3RDHub-Vietnam.apk"';
    add_header Cache-Control "no-cache";
}
location ^~ /install/app/android/ {
    alias $DIR/web/;
    add_header Cache-Control "no-cache";
}
EOF

echo "== 4. Gắn vào server {} của $DOMAIN"
FILES=$(nginx -T 2>/dev/null | awk '/^# configuration file /{f=$4; sub(":$","",f)} /server_name/ && /3rdhubvietnam\.tech/ {print f}' | sort -u)
if [ -z "$FILES" ]; then
  echo "!! Không thấy server_name $DOMAIN trong nginx trên VPS này. Web đang chạy ở chỗ khác: báo lại Claude."
  exit 1
fi
STAMP=$(date +%Y%m%d%H%M%S)
EDITED=""
for F in $FILES; do
  F=$(readlink -f "$F")
  case " $EDITED " in *" $F "*) continue ;; esac
  if grep -q "3rdhub-apk.conf" "$F"; then echo "   $F: đã gắn từ trước"; continue; fi
  cp "$F" "$F.bak-3rdhub-$STAMP"
  sed -i "/server_name[^;]*3rdhubvietnam\.tech/a\\    include $SNIP;" "$F"
  EDITED="$EDITED $F"
  echo "   Đã gắn vào $F (sao lưu: $F.bak-3rdhub-$STAMP)"
done

echo "== 5. Kiểm tra và nạp lại nginx"
if nginx -t; then
  systemctl reload nginx
else
  echo "!! Cấu hình lỗi, trả lại bản cũ"
  for F in $EDITED; do cp "$F.bak-3rdhub-$STAMP" "$F"; done
  nginx -t && systemctl reload nginx
  exit 1
fi

echo "== 6. Thử link"
sleep 1
echo "-- Trang:";  curl -sI https://$DOMAIN/install/app/android | grep -iE "^HTTP|content-type"
echo "-- File APK:"; curl -sI https://$DOMAIN/install/app/android/3RDHub-Vietnam.apk | grep -iE "^HTTP|content-type|content-disposition|content-length"
echo
echo "Xong. Gửi người dùng link: https://$DOMAIN/install/app/android"
