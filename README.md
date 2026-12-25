# Quiz Trắc Nghiệm Trực Tuyến — Chủ đề 4: Trách nhiệm với gia đình (HĐTN 12)

Ứng dụng Node.js + Express + Socket.IO quản lý trạng thái trong RAM, 30 câu hỏi × 20 giây, đúng +10 điểm, sai/bỏ qua 0 điểm, không loại ai, đồng hạng nếu bằng điểm và tổng thời gian trả lời đúng, có mã QR vào phòng và xuất Excel `.xlsx`.

## Chạy thử trên máy
```bash
npm install
ADMIN_PIN=1234 npm start
```
- Người chơi: `http://localhost:3000/`
- MC / Ban tổ chức: `http://localhost:3000/admin`

## Đưa lên GitHub
1. Tạo repository mới trên GitHub (ví dụ `quiz-chu-de-4-hdtn12`).
2. Mở terminal tại thư mục dự án và chạy:
```bash
git init
git add .
git commit -m "Init realtime quiz Chu de 4 HDTN 12"
git branch -M main
git remote add origin https://github.com/<ten-tai-khoan>/quiz-chu-de-4-hdtn12.git
git push -u origin main
```

## Deploy miễn phí lên Render
1. Đăng nhập **Render** -> **New +** -> **Web Service** -> chọn repo GitHub vừa đẩy.
2. Cấu hình:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Environment Variables:** thêm `ADMIN_PIN` (ví dụ `2026`).
3. Bấm **Create Web Service**. Sau khi build xong, mở `<link-render>/admin`, nhập mã PIN để lấy mã QR cho người chơi quét điện thoại.

## Deploy trên Railway
1. Vào **Railway** -> **New Project** -> **Deploy from GitHub repo**.
2. Chọn repo `quiz-chu-de-4-hdtn12`, vào **Variables** thêm `ADMIN_PIN`.
3. Mở **Settings > Networking > Generate Domain** để lấy link public.
