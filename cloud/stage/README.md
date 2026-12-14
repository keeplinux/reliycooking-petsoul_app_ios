# S1 · 只读联调服务

[任务卡](../../docs/tasks/T-20261214-06-cloud-s1.md) · [验收记录](../../docs/verification/cloud/S1-20261214.md) · [云服务计划](../../docs/cloud/PLAN.md)

用于在已有站点验证 HTTPS、数据库状态、备份恢复与隔离。Python 3.14 标准库通过 systemd 接管 Unix 套接字，宝塔 Nginx 负责 TLS。只读 SQLite 样本含两条模拟授权和两条已结束的测试指令。服务没有业务账户、密码、真实设备或执行命令的通道。不得用于保存客户数据或直接监听公网。

| 路径 | 结果 |
|---|---|
| GET /petsoul-stage/v1/live | 进程可响应返回 200 和 live |
| GET /petsoul-stage/v1/ready | 样本库能以只读方式打开、结构版本匹配、两张表均有行时返回 200 和 ready，否则返回 503 和 unavailable |

响应包含 service、version、status。两个探针均禁缓存。仅测试前缀内生效，拒绝查询参数、其他方法和未知路径。Nginx 丢弃客户端原始请求头和请求体，重设客户端来源。限额在进程内按来源计算，每 10 秒 30 次，超额返回 429。重启后重置，同一出口共用限额。只在专用路径关闭访问日志，应用不记录原始请求。上游或宿主日志仍需独立审阅。

## 开发机复测

在仓库根目录执行。限流测试独占当前出口约 23 秒，避免与 iPhone 同时运行。真机检查沿用项目测试运行器标识，使用已配置的 IOS_DEVICE_ID 和 IOS_DEVELOPMENT_TEAM，不更改业务 App。安装 Xcode、xcodegen 并解锁 iPhone。

```sh
python3 -B -m unittest discover -s cloud/stage -v
python3 -B cloud/stage/verify_https.py -v
sh cloud/stage/verify_iphone.sh
```

真机脚本分别打开公开地址，再由 XCUITest 核对 Safari 页面。可选的 StageProbe.testCloudHealth 独立验证 URLSession，需要测试运行器本身有网络权限。不能用网页结果代替业务 App 的网络请求。

## 部署与运维

只适用于已核实运行宝塔 Nginx、www 工作用户和 systemd 的测试主机。先在服务器外记录原 API 和官网根路径的证书校验结果、响应码、类型和内容摘要，并核对测试前缀尚无业务用途。对原虚拟主机、扩展和代理配置做仅管理员可读的独立备份，核验归档及文件摘要。先用实际运行的 Nginx 二进制执行配置检查，禁止启动另一个系统 Nginx。

1. 首次安装须确认 /opt/silifield-stage、同名 systemd 单元、套接字和专用扩展均未占用。在 /opt/silifield-stage 放置 server.py、store.py、test_stage.py、stage.conf 和本目录全部 service、socket、timer 文件。目录归 root 且权限 0755，代码和配置 0644，工作进程不可修改。
2. 在该目录执行 `python3 -B -m unittest -q`、`systemd-analyze verify "$PWD"/*.service "$PWD"/*.socket "$PWD"/*.timer`。仅首次执行 `python3 -B store.py seed`，独占创建 schema 1。对无敏感数据的合成样本执行 `chmod 0444 fixture.sqlite3`，供两个不同的动态服务用户读取。不要对业务库采用此权限。
3. 将上述单元以同名软链接加入 /etc/systemd/system，执行以下命令。只有 Nginx 工作用户和管理员可以访问套接字。监控使用该工作用户，应用和备份以独立动态用户运行。

```sh
systemctl daemon-reload
systemctl enable --now silifield-stage.socket silifield-stage-backup.timer silifield-stage-monitor.timer
systemctl start silifield-stage-backup.service silifield-stage-monitor.service
curl -fsS --unix-socket /run/silifield-stage.sock http://localhost/petsoul-stage/v1/ready
```

4. 在 API 虚拟主机自身已包含的 extension 目录新增 petsoul-stage.conf 软链接，指向 /opt/silifield-stage/stage.conf。核对原文件摘要，执行 `/www/server/nginx/sbin/nginx -t` 通过后才执行 `/www/server/nginx/sbin/nginx -s reload`。检查失败时移除本次新增的链接。核对外网原站基线与新路径，注意原站兜底也可能返回 200 HTML，必须核对 JSON。
5. 监控每 30 秒检查一次。查看 `journalctl -u silifield-stage.service -u silifield-stage-monitor.service` 中的故障和恢复事件。当前通知只到主机日志，未接外部值班渠道。备份每 5 分钟一次，同机目录 /var/lib/silifield-stage-backup/ 保存最近 12 份。检查备份时间和 timer 状态，同机备份不能覆盖主机丢失。

## 恢复与撤回

- 数据恢复前保留原库，核对最新快照年龄。管理员在运行目录执行 `python3 -B store.py restore "$SNAPSHOT" "$NEW_FILE"`，必须写到新文件。核对两张表的条数、内容 SHA-256、完整性和外键。恢复副本只含合成数据，设为 root 所有、0444 后在同一文件系统内原子切换，复测 ready 和备份任务。SQLite 文件头可能不同，验收使用逻辑数据摘要。
- 撤回前用 readlink 确认扩展确实是本服务的软链接。只撤掉该链接，重新检查并平滑重载。若检查失败，恢复链接并排查。确认原站后停止两个定时器、监控、备份、套接字和探针服务。长期下线同时禁用两个定时器和套接字，保留恢复点。重新上线先验证本地套接字，再启用扩展。
