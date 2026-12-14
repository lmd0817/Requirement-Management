"""演示配置和初始数据。仅在空数据库首次启动时使用。"""

from datetime import date, datetime, timedelta, timezone

ZONE = timezone(timedelta(hours=8))
TODAY = datetime.now(ZONE).date()


def stamp():
    return datetime.now(ZONE).isoformat(timespec="microseconds")


def day(offset):
    return (TODAY + timedelta(days=offset)).isoformat()


USERS = [
    dict(id="lin", name="林知远", role="项目负责人", team="项目管理部", color="indigo"),
    dict(id="chen", name="陈思远", role="交付负责人", team="数据产品组", color="cyan"),
    dict(id="su", name="苏晴", role="业务提交人", team="财务部", color="rose"),
    dict(id="zhou", name="周予安", role="交付负责人", team="业务系统组", color="amber"),
    dict(id="xu", name="许清", role="交付负责人", team="平台工程组", color="purple"),
    dict(id="lu", name="陆瑶", role="业务提交人", team="运营部", color="green"),
]
PEOPLE = {u["id"]: u for u in USERS}
PROJECTS = [
    dict(
        id="finance", name="财务数字化", color="blue", team="数据产品组", owner="chen"
    ),
    dict(
        id="retail", name="门店运营升级", color="teal", team="业务系统组", owner="zhou"
    ),
    dict(
        id="platform",
        name="企业协同平台",
        color="purple",
        team="平台工程组",
        owner="xu",
    ),
]
for project in PROJECTS:
    project["manager"] = "lin"
PROJECT = {p["id"]: p for p in PROJECTS}
STATUS = [
    "已提交",
    "评估中",
    "待补充",
    "已排期",
    "开发中",
    "待验收",
    "已完成",
    "暂缓",
    "未采纳",
]
TITLES = [
    "按门店导出对账明细",
    "门店库存异常自动提醒",
    "员工入职审批流程优化",
    "月度费用报销汇总报表",
    "会员积分补录支持批量导入",
    "统一消息中心已读同步",
    "应付账款到期提醒",
    "巡店任务增加照片回执",
    "跨部门审批代理人设置",
    "收款流水与订单自动匹配",
    "门店盘点差异追踪",
    "知识库文档按部门授权",
    "多币种结算差额核对",
    "促销活动按门店分组",
    "员工组织架构批量更新",
    "差旅预算占用明细",
    "商品退货原因分析",
    "会议室预订冲突提示",
    "财务凭证附件归档",
    "门店排班冲突提醒",
    "移动端审批意见留存",
    "供应商往来款余额查询",
    "门店日结数据回补",
    "部门工单关联项目",
    "发票税额校验",
    "跨店调拨进度查询",
    "合同审批增加会签节点",
    "费用分摊按成本中心导出",
    "售后工单超期提醒",
    "员工权限到期回收",
    "月结报表增加期间筛选",
    "门店督导巡检记录汇总",
    "审批记录支持全文检索",
    "供应商对账单下载",
    "新店开业清单模板",
    "跨团队文件共享申请",
    "预算执行率按月跟踪",
    "积分兑换库存同步",
    "审批意见支持抄送",
    "成本中心月度结转校验",
    "门店缺货日报订阅",
    "企业通讯录岗位筛选",
    "采购付款计划查询",
    "收银交接班异常提示",
    "部门会议纪要归档",
    "现金流汇总表自动生成",
    "区域销售目标跟踪",
    "协作空间成员管理",
]
PATTERN = [
    "开发中",
    "评估中",
    "待验收",
    "已排期",
    "开发中",
    "已完成",
    "待验收",
    "已提交",
    "评估中",
    "开发中",
    "已排期",
    "暂缓",
    "待补充",
    "已完成",
    "开发中",
    "评估中",
    "已完成",
    "已提交",
    "已排期",
    "已完成",
    "开发中",
    "待验收",
    "已完成",
    "已完成",
]


def event(actor, text, when=None):
    return dict(actor=actor, text=text, at=when or stamp())


def snapshot(r):
    return {
        k: r[k] for k in ("id", "title", "acceptance", "due", "scope", "description")
    }


def basics(rid, title, project, author, description, acceptance, created):
    return dict(
        id=rid,
        title=title,
        project=project,
        author=author,
        description=description,
        acceptance=acceptance,
        originalExpectation=acceptance,
        created=created,
        updated=created,
        owner="",
        preferred="",
        priority="普通",
        status="已提交",
        due="",
        forecastDue="",
        wanted="",
        scope=False,
        version=1,
        tasks=[],
        changes=[],
        events=[event(author, "提交了需求", created)],
        attachments=[],
        related="",
        note="",
    )


def seed_data():
    rows = []
    for i, title in enumerate(TITLES):
        p = PROJECTS[i % 3]
        author = "su" if i % 3 == 0 else "lu"
        age = [12, 4, 9, 5, 6, 11, 8, 1, 4, 10, 7, 13][i % 12] + (i // 12) * 4
        created = day(-age) + "T09:20:00+08:00"
        status = PATTERN[i % len(PATTERN)]
        r = basics(
            f"REQ-{1048-i}",
            title,
            p["id"],
            author,
            f"{PEOPLE[author]['team']}希望支持「{title}」，减少重复核对并保留处理结果。",
            f"业务提交人使用实际样例验证「{title}」，确认结果与业务记录一致。",
            created,
        )
        owner = p["owner"] if status != "已提交" else ""
        r.update(
            status=status,
            owner=owner,
            priority=["高", "普通", "高", "普通", "低", "普通"][i % 6],
            wanted=day(5 + i % 9),
            scope=status in ["已排期", "开发中", "已完成", "待验收"],
            updated=day(-min(age, i // 3)) + f"T{16-i%3:02d}:20:00+08:00",
        )
        if owner:
            r["events"].append(
                event(owner, "接单并开始评估", day(-age + 1) + "T10:10:00+08:00")
            )
        if r["scope"]:
            r["due"] = day(4 + (i % 9))
            r["events"].append(
                event("lin", "确认本期交付并排期", day(-age + 2) + "T14:30:00+08:00")
            )
        if status == "已完成":
            end = day(-((i // 2) % min(age - 2, 9)))
            r["events"].append(event(author, "验收通过", end + "T15:10:00+08:00"))
            r["due"] = end
        if status == "待补充":
            r["note"] = "请补充一份脱敏的业务样例。"
        if status == "暂缓":
            r["note"] = "本期优先保障月结，下一期重新评估。"
        r["updated"] = max(r["updated"], r["events"][-1]["at"])
        rows.append(r)
    r = rows[0]
    original = "任选一家门店导出 Excel，导出金额与该门店月结表一致。"
    r.update(
        description="月底对账时，财务需要手动拆分全量流水，逐店核对。希望可以选择门店直接导出 Excel 对账明细。",
        originalExpectation="能按门店导出对账明细，核对月结金额。",
        acceptance=original,
        due=day(5),
        wanted=day(3),
    )
    r["tasks"] = [
        dict(id=1, title="报表导出开发", owner="chen", done=True),
        dict(id=2, title="月结样例数据核对", owner="chen", done=False),
        dict(id=3, title="门店数据权限配置", owner="xu", done=False),
    ]
    baseline_time = day(-3) + "T09:00:00+08:00"
    baselines = [
        dict(
            id=f"BL-{n+1:03d}",
            project=p["id"],
            name="一期确认范围",
            owner="lin",
            at=baseline_time,
            items=[
                snapshot(x)
                for x in rows
                if x["project"] == p["id"]
                and x["scope"]
                and x["created"] < baseline_time
            ],
        )
        for n, p in enumerate(PROJECTS)
    ]
    change = dict(
        id=1,
        author="su",
        proposal="在门店明细之外增加按区域汇总。",
        reason="财务区域负责人需核对辖区合计。",
        acceptance=original + " 区域汇总金额等于辖区门店合计。",
        impact="新增汇总口径核对，预计增加 2 个工作日。",
        due=day(7),
        status="本期增加",
        at=day(-2) + "T10:00:00+08:00",
        decider="lin",
        decided=day(-1) + "T15:30:00+08:00",
        before=snapshot(r),
        decisionBefore=snapshot(r),
        assessor="chen",
    )
    r.update(acceptance=change["acceptance"], due=change["due"])
    change["after"] = snapshot(r)
    r["changes"] = [change]
    r["events"].append(
        event(
            "lin", "批准本期增加区域汇总，更新了验收条件和交付日期", change["decided"]
        )
    )
    r["events"].append(
        event("chen", "已完成门店导出开发，正在核对月结数据", r["updated"])
    )
    return rows, baselines
